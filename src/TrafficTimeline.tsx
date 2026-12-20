import { useEffect, useId, useMemo, useRef, useState, type PointerEvent, type ReactElement } from "react"
import { ArrowDownLeft, ArrowUpRight, Flag, Pause, Play, RefreshCw, TimerReset } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "./components/ui/dialog"
import { displayVolume, mergeWindow, nearestPoint, rates, summarize, type MetricKey, type RatePoint, type WindowAction, type WindowData } from "./timeline"
import type { Translate } from "./routing/model"
import { IntervalReview } from "./experience/IntervalReview"
import { clippedSpan,moveEndpoint,type Span } from "./experience/spanStats"
import "./timeline.css"

type Props={call:WindowAction;t:Translate}
const empty:WindowData={session:"",samples:[]}
const formatTime=(stamp:number)=>new Date(stamp).toLocaleTimeString([], {hour12:false,hour:"2-digit",minute:"2-digit",second:"2-digit"})
const volume=(n:number)=>displayVolume(n,false)

function useWindow(call:WindowAction,pause:boolean) {
  const [data,setData]=useState(empty)
  const baseline=useRef(empty)
  const [failed,fail]=useState(false)
  const [busy,marking]=useState(false)
  const [refresh,reload]=useState(0)
  const sequence=useRef(0)
  const pollBusy=useRef(false)
  const locked=useRef(false)
  useEffect(()=>()=>{
    sequence.current++
  },[])
  async function read(operation:"read"|"mark"|"clear") {
    const writing=operation!=="read"
    if(locked.current || !writing && pollBusy.current)return
    const id=++sequence.current
    const {session,samples}=baseline.current
    if(writing){marking(true);locked.current=true}
    else pollBusy.current=true
    try{
      const next=await call({operation,session,after:samples[samples.length-1]?.time??0})
      if(id!==sequence.current)return
      baseline.current=mergeWindow(baseline.current,next)
      setData(baseline.current)
      fail(false)
    }catch{if(id===sequence.current)fail(true)}
    finally{
      if(writing){locked.current=false;marking(false)}
      else pollBusy.current=false
    }
  }
  useEffect(()=>{
    if(pause)return
    let live=true
    let timer:number
    async function poll() {
      if(!live || document.hidden)return
      await read("read")
      if(live)timer=window.setTimeout(poll,1000)
    }
    function resume(){
      clearTimeout(timer)
      if(!document.hidden)void poll()
    }
    void poll()
    document.addEventListener("visibilitychange",resume)
    return ()=>{live=false; clearTimeout(timer);document.removeEventListener("visibilitychange",resume)}
  },[call,pause,refresh])
  return {data,busy,failed,read,retry:()=>reload(n=>n+1)}
}

type Channel="both"|MetricKey
const keys:MetricKey[]=["download","upload"]

function TimelinePlot({data,direction,point,select,t,bits,paused,range}:{
 range?:Span;
 data:RatePoint[];direction:Channel;point:RatePoint;select:(point:RatePoint)=>void;t:Translate;bits:boolean;paused:boolean
}) {
  const id=useId().replace(/:/g,"")
  const first=data[0].time
  const end=data[data.length-1].time
  const span=Math.max(1,end-first)
  const x=(time:number)=>(time-first)/span*600
  const visible=keys.filter(k=>direction==="both"||direction===k)
  const ceiling=Math.max(1,...visible.map(k=>Math.max(...data.map(p=>p[k]))))
  const y=(n:number)=>146-(n/ceiling)*130
  const location=data.indexOf(point)
  function inspect(e:PointerEvent<HTMLDivElement>){
    const rect=e.currentTarget.getBoundingClientRect()
    const at=first+span*Math.min(1,Math.max(0,(e.clientX-rect.left)/rect.width))
    select(data[nearestPoint(data,at)])
  }
  return <div className="timeline-plot">
    <div role="slider" tabIndex={0} aria-label={t("拖动查看时间点","Inspect traffic by time")}
      aria-valuemin={0} aria-valuemax={data.length-1} aria-valuenow={location}
      aria-valuetext={[formatTime(point.time),...visible.map(k=>displayVolume(point[k],true,bits))].join(" · ")}
      onPointerDown={e=>{if(e.button!==0||!e.isPrimary)return;e.currentTarget.setPointerCapture(e.pointerId);inspect(e)}}
      onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))inspect(e)}}
      onKeyDown={e=>{
        const next:Record<string,number>={ArrowLeft:location-1,ArrowRight:location+1,Home:0,End:data.length-1}
        if(!Object.prototype.hasOwnProperty.call(next,e.key))return
        e.preventDefault();select(data[Math.max(0,Math.min(next[e.key],data.length-1))])
      }}>
      <svg viewBox="0 0 600 156" preserveAspectRatio="none" aria-hidden>
        <path d="M0 16H600M0 49H600M0 81H600M0 114H600M0 146H600" fill="none" stroke="currentColor" opacity=".1" strokeDasharray="3 4"/>
        {range&&<rect className="timeline-selection" x={x(data[range[0]].time)} y="2" width={x(data[range[1]].time)-x(data[range[0]].time)} height="150" rx="4" fill="var(--tint)" fillOpacity=".14" stroke="var(--tint)" strokeWidth="1" strokeDasharray="4 2"/>}
        {visible.map(key=>{
          const stroke=data.map((p,i)=>(i===0||p.gap?"M":"L")+x(p.time).toFixed(2)+" "+y(p[key]).toFixed(2)).join("")
          return <g key={key} className={"plot-"+key}>
            <defs><linearGradient id={id+key} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="currentColor" stopOpacity=".24"/><stop offset="1" stopColor="currentColor" stopOpacity=".015"/>
            </linearGradient></defs>
            {!data.some((p,i)=>i>0&&p.gap)&&<path d={stroke+"L600 146H0Z"} fill={"url(#"+id+key+")"}/>}
            <path d={stroke} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/>
          </g>
        })}
        <path d={"M"+Math.max(1,Math.min(599,x(point.time)))+" 4V151"} stroke="currentColor" strokeDasharray="3 2" opacity=".6" vectorEffect="non-scaling-stroke"/>
      </svg>
      {visible.map(k=><i key={k} className={"plot-"+k} style={{left:x(point.time)/6+"%",top:y(point[k])/1.56+"%"}}/>)}
    </div>
    <div className="timeline-axis"><span>{formatTime(first)}</span><b aria-live="off">{paused?formatTime(point.time):t("实时","Live")}</b><span>{formatTime(end)}</span></div>
  </div>
}

function MeterBody({t,call}:Props) {
  const [period,setPeriod]=useState(120)
  const [direction,setDirection]=useState<Channel>("both")
  const [bits,unit]=useState(false)
  const [freeze,setFreeze]=useState<number>()
  const [bounds,setBounds]=useState<Span>()
  const paused=freeze!=null
  const {data,busy,failed,read,retry}=useWindow(call,paused)
  const rows=useMemo(()=>rates(data.samples,period),[data,period])
  const range=bounds&&rows.length>1?clippedSpan(bounds,rows.length):undefined
  const latest=rows[rows.length-1]
  const point=paused&&rows.length?rows[nearestPoint(rows,freeze)]:latest
  const speed=(n:number)=>displayVolume(n,true,bits)
  const mark=data.mark
  const since=mark&&latest?Math.max(0,Math.floor((latest.time-mark.time)/1000)):0
  const certain=point && !point.gap
  const labels={download:t("下载","Download"),upload:t("上传","Upload")}
  const pick=(p:RatePoint)=>{
    setFreeze(p.time)
    if(range)setBounds(moveEndpoint(range,rows.indexOf(p)))
  }
  function setIntervalBounds(next:Span){
    const fixed=clippedSpan(next,rows.length)
    setBounds(fixed)
    setFreeze(rows[fixed[0]===range?.[0]?fixed[1]:fixed[0]].time)
  }
  return <div className="timeline-body">
    <div className="timeline-actions">
      <Tabs value={String(period)} onValueChange={v=>{setPeriod(Number(v));setBounds(undefined);setFreeze(undefined)}}>
        <TabsList aria-label={t("观察时长","Time window")}>
          {[[30,t("30 秒","30s")],[120,t("2 分钟","2m")],[600,t("10 分钟","10m")]].map(([v,label])=>
            <TabsTrigger key={v} value={String(v)}>{label}</TabsTrigger>)}
        </TabsList>
      </Tabs>
      <Button type="button" variant="outline" size="sm" disabled={!point} onClick={()=>{setBounds(undefined);setFreeze(paused?undefined:point.time)}}>
        {paused?<Play data-icon="inline-start"/>:<Pause data-icon="inline-start"/>}
        {paused?t("回到实时","Live"):t("暂停","Pause")}
      </Button>
    </div>
    {failed && <div className="timeline-actions" role="alert"><span>{t("连接状态已改变，请重试。","Check the connection and retry.")}</span>
      <Button type="button" variant="ghost" size="sm" onClick={()=>{setBounds(undefined);setFreeze(undefined);retry()}}><RefreshCw/>{t("重试","Retry")}</Button></div>}
    <div className="timeline-totals">
      {keys.map(k=><Button key={k} type="button" variant="ghost" className={"plot-"+k} aria-pressed={direction==="both"||direction===k}
        aria-label={labels[k]} onClick={()=>setDirection(direction===k?"both":k)}>
        <span>{k==="download"?<ArrowDownLeft/>:<ArrowUpRight/>}{labels[k]}</span>
        <strong>{certain?speed(point[k]):"—"}</strong>
      </Button>)}
    </div>
    {rows.length>=2?<TimelinePlot t={t} data={rows} range={range} direction={direction} select={pick} point={point} bits={bits} paused={paused}/>:
      <p role="status" className="timeline-placeholder">{t("等待下一次采样…","Waiting for another sample…")}</p>}
    <div className="timeline-actions">
      {rows.length>=2&&<Button type="button" size="sm" variant="outline" className="interval-toggle" aria-pressed={!!range}
        onClick={()=>{
          if(range){setBounds(undefined);return}
          const end=rows.length-1
          setIntervalBounds([Math.max(0,end-Math.max(1,Math.floor(end/2))),end])
        }}>{range?t("退出选区","End selection"):t("区间对比","Compare range")}</Button>}
      <small>{paused?t("已暂停查看，后台继续采样","Paused. Still sampling."):t("拖动曲线查看，点上传或下载单独显示","Drag to inspect. Tap a direction to isolate.")}</small>
      <Button type="button" variant="outline" size="sm" aria-label={t("切换速率单位","Change rate units")}
        onClick={()=>unit(!bits)}>{bits?"bit/s":"B/s"}</Button>
    </div>
    {range&&<IntervalReview rows={rows} span={range} change={setIntervalBounds} bits={bits} t={t}/>}
    <div className="timeline-metrics">
      {keys.map(k=>{
        const stats=summarize(rows,k)
        return <section key={k}>
          <b className={"plot-"+k}>{labels[k]}</b>
          <small>{range?t("全窗口流量","Window total"):t("区间流量","Transferred")}</small><strong>{volume(stats.total)}</strong>
          <small>{t("平均速率","Average")}</small><span>{speed(stats.average)}</span>
          <Button type="button" variant="outline" size="sm" disabled={!stats.peak} aria-label={t("定位"+labels[k]+"峰值","Jump to peak "+labels[k])}
            onClick={()=>{if(stats.peak){setDirection(k);setBounds(undefined);setFreeze(stats.peak.time)}}}>
            <small>{t("峰值","Peak")}</small><span>{stats.peak?speed(stats.peak[k]):"—"}</span>
          </Button>
        </section>
      })}
    </div>
    <div className="timeline-marker">
      <div className="timeline-actions"><strong>{mark?t("标记后流量","Since marker"):t("流量标记","Traffic marker")}</strong>
        {mark && <small>{formatTime(mark.time)} · {Math.floor(since/60)}m {since%60}s</small>}</div>
      {mark&&latest?<div className="timeline-actions"><span>↓ {volume(latest.down-mark.down)}</span><span>↑ {volume(latest.up-mark.up)}</span></div>:
        <small>{t("在下载前打标记，可单独统计本次操作期间的流量。","Mark before a download to track traffic during that interval.")}</small>}
      <div className="timeline-actions">
        <Button variant="outline" type="button" disabled={busy||!point||paused||failed} onClick={()=>void read("mark")}>
          <Flag data-icon="inline-start"/>{mark?t("重新标记","Reset marker"):t("从现在计量","Mark now")}</Button>
        {mark && <Button variant="ghost" type="button" disabled={busy||paused||failed} onClick={()=>void read("clear")}>
          <TimerReset data-icon="inline-start"/>{t("清除标记","Clear marker")}</Button>}
      </div>
    </div>
  </div>
}

export function TrafficTimeline({call,t,children}: Props & {children:ReactElement}) {
  const [open,setOpen]=useState(false)
  const title=useRef<HTMLHeadingElement>(null)
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger asChild>{children}</DialogTrigger>
    {open && <DialogContent data-glass-skip="" className="timeline-dialog" onOpenAutoFocus={event=>{event.preventDefault();title.current?.focus({preventScroll:true})}}>
      <DialogHeader>
        <DialogTitle ref={title} tabIndex={-1}>{t("流量时间轴","Traffic timeline")}</DialogTitle>
        <DialogDescription>{t("仅在本机保留最近十分钟的采样。断开连接即清空。","Last ten minutes in memory on this device. Cleared on disconnect.")}</DialogDescription>
      </DialogHeader>
      <MeterBody call={call} t={t}/>
    </DialogContent>}
  </Dialog>
}
