import { useCallback, useEffect, useId, useRef, useState, type ReactElement } from "react"
import { Clock3, Gauge, Plus, TimerOff } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogTrigger } from "./components/ui/dialog"
import { displayVolume } from "./timeline"
import type { Translate } from "./routing/model"
import "./session-limits.css"

export type LimitState = {
  session: string
  active: boolean
  deadline: number
  remaining: number
  cap: number
  used: number
  due?: "time"|"volume"
}
type Operation = "read"|"arm"|"cancel"|"extend"
type Props = {
  t: Translate
  call: (query:object)=>Promise<LimitState>
  children: (active:boolean)=>ReactElement
}
const size=(n:number)=>displayVolume(n,false)
const countdown=(ms:number)=>{
  const seconds=Math.max(0,Math.ceil(ms/1000))
  return [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(v=>String(v).padStart(2,"0")).join(":")
}

export function SessionLimits({call,t,children}:Props) {
  const [open,show]=useState(false)
  const [plan,update]=useState<LimitState>()
  const [minutes,duration]=useState("")
  const [quota,budget]=useState("")
  const [busy,pending]=useState(false)
  const [failure,fail]=useState(false)
  const token=useRef(0)
  const writing=useRef(false)
  const reading=useRef(false)
  const heading=useRef<HTMLHeadingElement>(null)
  const id=useId()
  const sync=useCallback(async(operation:Operation,session="",mins=0,mib=0)=>{
    const mutation=operation!=="read"
    if(writing.current||!mutation&&reading.current)return
    const ticket=++token.current
    if(mutation){writing.current=true;pending(true)} else reading.current=true
    try{
      const value=await call({operation,session,minutes:mins,miB:mib})
      if(ticket!==token.current)return
      update(value)
      fail(false)
      if(operation==="cancel"){duration("");budget("")}
    }catch{if(ticket===token.current)fail(true)}
    finally{
      if(mutation){writing.current=false;pending(false)}else reading.current=false
    }
  },[call])
  useEffect(()=>{
    void sync("read")
    if(!open)return
    const timer=window.setInterval(()=>{if(!document.hidden)void sync("read")},1000)
    return ()=>window.clearInterval(timer)
  },[open,sync])
  const mins=Number(minutes),mib=Number(quota)
  const valid=mins+mib>0 && mins<=1440 && mib<=1048576
  const headingLabel=t("自动断开","Auto disconnect")
  const muted=busy || !plan || !!plan?.due
  return <Dialog open={open} onOpenChange={show}>
    <DialogTrigger asChild>{children(Boolean(plan?.active))}</DialogTrigger>
    {open && <DialogContent className="limit-dialog" data-glass-skip="" onOpenAutoFocus={event=>{event.preventDefault();heading.current?.focus({preventScroll:true})}}>
      <DialogHeader>
        <DialogTitle ref={heading} tabIndex={-1}>{headingLabel}</DialogTitle>
        <DialogDescription>{t("仅影响本次连接。达到任一条件时断开代理，之后的流量可能直连。","Only for this session. Reaching either limit disconnects the proxy. Traffic may then go directly.")}</DialogDescription>
      </DialogHeader>
      <div className="limit-stack">
        {plan?.active ? <>
          {plan.deadline>0 && <section className="limit-status">
            <div className="route-line"><span><Clock3/>{t("剩余时间","Time left")}</span>
              <Button type="button" size="sm" variant="outline" disabled={muted||plan.remaining>85500000}
                onClick={()=>void sync("extend",plan.session,15)}>
                <Plus data-icon="inline-start"/>{t("15 分钟","15 min")}
              </Button>
            </div>
            <strong role="timer">{countdown(plan.remaining)}</strong>
            <small>{t("计划断开 ","Disconnect at ")}{new Date(plan.deadline).toLocaleString()}</small>
          </section>}
          {plan.cap>0 && <section className="limit-status">
            <div className="route-line"><span><Gauge/>{t("已用额度","Data used")}</span>
              <Button type="button" size="sm" variant="outline" disabled={muted || plan.cap+100*1048576>2**40}
                onClick={()=>void sync("extend",plan.session,0,100)}><Plus data-icon="inline-start"/>100 MiB</Button></div>
            <strong>{size(plan.used)} <small>/ {size(plan.cap)}</small></strong>
            <progress value={Math.min(plan.used,plan.cap)} max={plan.cap} aria-label={t("流量额度","Traffic limit")}/>
            <small>{t("可用 ","Remaining ")}{size(plan.cap-plan.used)}</small>
          </section>}
          <Button type="button" variant="outline" onClick={()=>void sync("cancel",plan.session)} disabled={muted}>
            <TimerOff data-icon="inline-start"/>{t("取消计划，保持连接","Cancel and stay connected")}
          </Button>
        </> : <>
          <Field data-invalid={mins>1440}>
            <FieldLabel htmlFor={id+"-minutes"}>{t("倒计时（分钟）","Duration (minutes)")}</FieldLabel>
            <Input id={id+"-minutes"} inputMode="numeric" disabled={busy} value={minutes} aria-invalid={mins>1440}
              placeholder={t("可选，1–1440","Optional, 1–1440")} onChange={e=>{if(/^\d{0,4}$/.test(e.target.value))duration(e.target.value)}}/>
            <div className="limit-presets">{[15,30,60,120].map(n=>
              <Button type="button" size="sm" key={n} aria-pressed={mins===n} variant={mins===n?"secondary":"outline"}
                disabled={busy} onClick={()=>duration(mins===n?"":String(n))}>{t(n+" 分",n+"m")}</Button>)}</div>
          </Field>
          <Field data-invalid={mib>1048576}>
            <FieldLabel htmlFor={id+"-quota"}>{t("新增流量上限（MiB）","Additional data (MiB)")}</FieldLabel>
            <Input id={id+"-quota"} inputMode="numeric" value={quota} disabled={busy} aria-invalid={mib>1048576}
              placeholder={t("可选，最多 1 TiB","Optional, up to 1 TiB")} onChange={e=>{if(/^\d{0,7}$/.test(e.target.value))budget(e.target.value)}}/>
            <div className="limit-presets">{[100,500,1024,5120].map(n=>
              <Button type="button" size="sm" key={n} aria-pressed={mib===n} variant={mib===n?"secondary":"outline"}
                disabled={busy} onClick={()=>budget(mib===n?"":String(n))}>{n>=1024?n/1024+" GiB":n+" MiB"}</Button>)}</div>
          </Field>
          <small>{t("至少填写一项，留空或填 0 即不限制。流量从启用时开始累计上传和下载。","Set at least one limit. Blank or zero means unlimited. Upload and download count from activation.")}</small>
          {mins>1440||mib>1048576?<p role="alert">{t("最多 24 小时和 1 TiB。","Maximum 24 hours and 1 TiB.")}</p>:null}
          <Button type="button" disabled={!valid||muted} onClick={()=>void sync("arm",plan?.session,mins,mib)}>{t("启用自动断开","Enable auto disconnect")}</Button>
        </>}
        {failure && <p role="alert">{t("未能读取或修改计划，请确认连接状态后重试。","Could not load or change the plan. Check the connection and retry.")}</p>}
        <small>{t("原生服务约每秒检查一次。系统休眠、授权或传输速度可能导致延迟或少量超出。重启代理会清除计划。","Checked about once per second. System sleep, permissions or fast transfers can cause delay or overshoot. Restarting clears the plan.")}</small>
      </div>
    </DialogContent>}
  </Dialog>
}
