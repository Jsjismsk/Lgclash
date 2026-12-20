import { useEffect, useRef, useState } from "react"
import { GlassSlideToConfirm, type GlassSlideToConfirmProps } from "@/components/liquid-glass"
import { Slider } from "@/components/ui/slider"
import { crossedTrack,modeKey,slideMode,useLightTrack } from "./slideMode"
import { useAppearance } from "./appearance"
import "./connection-slide.css"

// Keep the same control for the entire gesture if automatic load shedding
// happens mid-drag. The normal renderer uses the original glass component.
export function ConnectionSlide(props: GlassSlideToConfirmProps) {
  const {graphics}=useAppearance()
  const [preference]=useState(()=>slideMode(localStorage.getItem(modeKey)))
  const preferLight=useLightTrack(preference,graphics)
  const [held,hold]=useState<boolean>()
  const light=held??preferLight
  return <div className="contents" data-stagger=""
    onPointerDownCapture={e=>{if(e.isPrimary&&!props.disabled)hold(light)}}
    onPointerCancelCapture={e=>{if(e.isPrimary)hold(undefined)}}
    onLostPointerCapture={e=>{if(e.isPrimary)hold(undefined)}}
    onPointerUp={e=>{if(e.isPrimary)hold(undefined)}}>
    {light?<LightTrack {...props}/>:<GlassSlideToConfirm {...props}/>}
  </div>
}

type Drag={id:number;start:number;travel:number;thumb:HTMLElement;label:HTMLElement|null;frame:number;offset:number}
function LightTrack({children,disabled,onConfirm,errorLabel,pendingLabel,successLabel,resetAfter=1500}:GlassSlideToConfirmProps){
  const [state,change]=useState<"idle"|"pending"|"success"|"failed">("idle")
  const [position,move]=useState(0)
  const drag=useRef<Drag|null>(null)
  const locking=useRef(false)
  const alive=useRef(true)
  const timer=useRef<number>(0)
  const key=useRef(0)
  function resetDrag(){
    const active=drag.current
    drag.current=null
    if(!active)return
    cancelAnimationFrame(active.frame)
    active.thumb.style.removeProperty("transform")
    active.thumb.setAttribute("aria-valuenow","0")
    active.label?.style.removeProperty("opacity")
  }
  function trackPointer(x:number){
    const current=drag.current
    if(!current)return
    current.offset=Math.max(0,Math.min(x-current.start,current.travel))
    if(current.frame)return
    // Only two compositor properties change during a drag, never the
    // whole Slider tree. Keep the accessible value in sync once per frame.
    current.frame=requestAnimationFrame(()=>{
      current.frame=0
      const progress=current.offset/current.travel
      current.thumb.style.transform="translate3d("+(current.offset-24)+"px,0,0)"
      current.thumb.setAttribute("aria-valuenow",String(Math.round(progress*100)))
      if(current.label)current.label.style.opacity=String(1-.9*progress)
    })
  }
  function cancel(){
    resetDrag()
    window.clearTimeout(key.current)
    key.current=0
    if(!locking.current)move(0)
  }
  useEffect(()=>{
    alive.current=true
    window.addEventListener("blur",cancel)
    document.addEventListener("visibilitychange",cancel)
    return ()=>{
      alive.current=false
      resetDrag()
      window.clearTimeout(key.current)
      window.clearTimeout(timer.current)
      window.removeEventListener("blur",cancel)
      document.removeEventListener("visibilitychange",cancel)
    }
  },[])
  useEffect(()=>{if(disabled)cancel()},[disabled])
  async function confirm(){
    if(disabled||locking.current||document.hidden)return
    resetDrag();locking.current=true;move(100);change("pending")
    try{
      await onConfirm()
      if(!alive.current)return
      change("success")
      if(resetAfter)timer.current=window.setTimeout(()=>{
        locking.current=false;move(0);change("idle")
      },resetAfter)
    }catch{
      if(!alive.current)return
      locking.current=false;move(0);change("failed")
    }
  }
  const label=state==="success"?successLabel:state==="pending"?pendingLabel:state==="failed"?errorLabel:children
  const locked=disabled||state==="pending"||state==="success"
  return <div className="connection-action light-connect" aria-busy={state==="pending"} data-phase={state} data-glass-skip="">
    <span className="light-instruction" aria-hidden style={{opacity:state==="pending"||state==="success"?1:1-position*.009}}>{label}</span>
    <Slider className="light-travel" min={0} max={100} value={[position]} step={1} aria-label={children}
      disabled={locked} aria-valuetext={label} style={{"--thumb-offset":(position-50)*.48+"px"} as React.CSSProperties}
      onPointerDown={e=>{
        if(locked||drag.current||!e.isPrimary||e.button!==0||!(e.target instanceof Element)||!e.target.matches("[data-slot=slider-thumb]")){
          e.preventDefault();return
        }
        window.clearTimeout(key.current);key.current=0
        const travel=e.currentTarget.getBoundingClientRect().width
        if(travel<1||!(e.target instanceof HTMLElement)){e.preventDefault();return}
        move(0)
        drag.current={id:e.pointerId,start:e.clientX,travel,thumb:e.target,frame:0,offset:0,
          label:e.currentTarget.parentElement?.querySelector(".light-instruction")??null}
        if(state==="failed")change("idle")
      }}
      onPointerMove={e=>{
        e.preventDefault()
        if(e.pointerId===drag.current?.id)trackPointer(e.clientX)
      }}
      onPointerUp={e=>{
        const active=drag.current
        if(!active||active.id!==e.pointerId)return
        if(crossedTrack(active.start,e.clientX,active.travel))void confirm()
        else cancel()
      }}
      onPointerCancel={e=>{if(drag.current?.id===e.pointerId)cancel()}}
      onLostPointerCapture={e=>{if(drag.current?.id===e.pointerId)cancel()}}
      onKeyDown={e=>{
        if(locked||e.repeat||drag.current)return
        if(e.key==="End"){e.preventDefault();void confirm()}
        else if(e.key==="Enter"||e.key===" "){
          e.preventDefault()
          if(!key.current)key.current=window.setTimeout(()=>{key.current=0;void confirm()},650)
        }else if(e.key==="ArrowRight"||e.key==="ArrowUp"){
          e.preventDefault()
          if(position>=90)void confirm()
          else move(position+10)
        }else if(e.key==="ArrowLeft"||e.key==="ArrowDown"){e.preventDefault();move(Math.max(0,position-10))}
        else if(e.key==="Home"||e.key==="Escape"){e.preventDefault();cancel()}
      }}
      onKeyUp={e=>{if(e.key==="Enter"||e.key===" ")cancel()}}
      onBlur={()=>{if(!drag.current)cancel()}}/>
  </div>
}
