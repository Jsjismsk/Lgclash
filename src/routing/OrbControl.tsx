import { useRef, useState, type ReactNode } from "react"
import { Halo } from "../experience/Halo"
import { Activity, ArrowLeft, ArrowRight, FileSliders, Waypoints } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "../components/ui/popover"
import type { Translate } from "./model"
import "./routing.css"

export function orbMotion(running:boolean, busy:boolean, down:number, up:number) {
  const power = running ? Math.min(1, Math.log1p((Math.max(0,down) + Math.max(0,up)) / 2048) / 9) : 0
  return {
    energy: busy ? 1 : running ? .74 + power * .26 : .48,
    speed: busy ? 1.45 : running ? 1 + power * .72 : .72,
    waviness: running ? 1 + power * .45 : .85,
    hueShift: running ? power * (up>down ? -.11 : .11) : 0,
  }
}

export interface OrbActions {
  profiles: () => void
  proxies: () => void
  requests: () => void
}

export function OrbControl({ t, phase, running, mode, profile, down, up, actions, busy, children }: {
  t:Translate; phase:string; mode:string; profile?:string; running:boolean; down:number; up:number; busy:boolean
  actions: OrbActions; children:ReactNode
}) {
  const [open, setOpen] = useState(false)
  const drag = useRef<{x:number; y:number; id:number} | undefined>(undefined)
  const suppress = useRef(false)
  const [hint, setHint] = useState(0)
  const proxies = profile ? actions.proxies : actions.profiles
  const left = profile ? t("代理节点","Proxies") : t("导入配置","Import profile")
  const right = t("查看连接","Connections")
  const label = t("光球快捷操作","Orb shortcuts")
  const go = (next:()=>void) => { setOpen(false); next() }
  const reset = () => { drag.current=undefined;setHint(0) }
  const rate=(n:number)=> n>=1048576 ? (n/1048576).toFixed(1)+" MB/s" : Math.round(n/1024)+" KB/s"
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger asChild>
      <button type="button" className="orb-control" data-wait={busy} data-running={running}
        aria-label={label} aria-keyshortcuts="ArrowLeft ArrowRight" title={t("轻点查看详情，左右滑动切换页面","Click for details or swipe left or right")}
        onPointerDown={e => {
          if (!e.isPrimary || e.button!==0) return
          suppress.current=false
          drag.current={x:e.clientX,y:e.clientY,id:e.pointerId}
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={e => {
          const start=drag.current
          if (!start || e.pointerId!==start.id) return
          const x=e.clientX-start.x
          const y=e.clientY-start.y
          const next=Math.abs(x)>=22 && Math.abs(x)>1.5*Math.abs(y) ? Math.sign(x) : 0
          if (next!==hint) setHint(next)
        }}
        onPointerUp={e => {
          const start=drag.current
          if (!start || e.pointerId!==start.id) return
          const x=e.clientX-start.x
          const y=e.clientY-start.y
          reset()
          suppress.current=Math.hypot(x,y)>14
          if (Math.abs(x)>=Math.max(38,e.currentTarget.clientWidth*.22) && Math.abs(x)>Math.abs(y)*1.5)
            go(x<0 ? proxies : actions.requests)
        }}
        onPointerCancel={reset} onLostPointerCapture={reset}
        onClick={e=>{ if(suppress.current && e.detail!==0) e.preventDefault(); suppress.current=false }}
        onKeyDown={e=>{
          if(e.key==="ArrowLeft" || e.key==="ArrowRight") {
            e.preventDefault()
            go(e.key==="ArrowLeft"?proxies:actions.requests)
          }
        }}>
        {children}
        <Halo live={running} busy={busy} up={up} down={down}/>
        {hint!==0 && <span className="orb-hint">{hint<0?<><ArrowLeft/>{left}</>:<>{right}<ArrowRight/></>}</span>}
      </button>
    </PopoverTrigger>
    <PopoverContent collisionPadding={16} sideOffset={4} data-glass-skip="" className="context-note orb-menu" aria-label={label}>
      <div className="route-line"><strong>{phase}</strong><span>{mode}</span></div>
      {running && <div className="route-line orb-flow"><span>↓ {rate(down)}</span><span>↑ {rate(up)}</span></div>}
      <Button type="button" variant="outline" onClick={()=>go(actions.profiles)}><FileSliders data-icon="inline-start"/>
        <span className="truncate">{profile || t("导入配置","Import profile")}</span></Button>
      <div className="route-columns">
        <Button type="button" variant="ghost" onClick={()=>go(proxies)}><Waypoints data-icon="inline-start"/>{left}</Button>
        <Button type="button" variant="ghost" onClick={()=>go(actions.requests)}><Activity data-icon="inline-start"/>{right}</Button>
      </div>
      <small>{t("向左滑动前往代理，向右滑动查看连接。","Swipe left for proxies or right for connections.")}</small>
    </PopoverContent>
  </Popover>
}
