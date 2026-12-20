import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { animate } from "motion/mini"
import { ChevronDown, Sparkles, RotateCcw, Play } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import type { Translate } from "../routing/model"
import { readMotionSettings, motionDefaults, frameOptions, type Pace, type Touch } from "./rhythm"
import "./studio.css"

export type { Translate }
const key="lg.visual.rhythm"
const motionQuery=()=>matchMedia("(prefers-reduced-motion: reduce)")
function currentSettings(){
  const prefs=readMotionSettings(localStorage.getItem(key))
  return localStorage.getItem("motion")==="off"?{...prefs,pace:"still" as const}:prefs
}
export function pageMotion(){
  const {pace,cascade}=currentSettings()
  return frameOptions(pace,motionQuery().matches,cascade)
}
export function setTransitions(enabled:boolean) {
  const options=currentSettings()
  if(enabled&&options.pace==="still")localStorage.setItem(key,JSON.stringify({...options,pace:"glide"}))
  localStorage.setItem("motion",enabled?"on":"off")
  window.dispatchEvent(new Event("lg:motion"))
}
export function useMotionSurface(){
  useLayoutEffect(()=>{
    let options=currentSettings()
    const query=motionQuery()
    const root=document.documentElement
    const active: HTMLElement[]=[]
    function sync(){
      options=currentSettings()
      const frame=frameOptions(options.pace,query.matches,options.cascade)
      root.dataset.pace=query.matches?"still":options.pace
      root.dataset.cascade=String(options.cascade)
      root.style.setProperty("--view-duration",frame.duration+"ms")
      root.style.setProperty("--view-distance",frame.rise+"px")
      for(const el of active.splice(0))el.remove()
    }
    function feedback(e:MouseEvent){
      if(e.detail===0||query.matches||options.pace==="still"||options.touch==="none"||document.hidden)return
      const target=e.target instanceof Element ? e.target.closest("button,a,[role=tab],[role=switch],[role=radio],[role=menuitem]"):null
      if(!target || target.closest("[inert],:disabled,[aria-disabled=true],.orb-control,[data-silent]"))return
      const el=document.createElement("div")
      el.className="tap-light "+options.touch
      el.setAttribute("aria-hidden","true")
      el.dataset.glassSkip=""
      el.style.transform="translate3d("+e.clientX+"px,"+e.clientY+"px,0)"
      if(options.touch==="prism")for(let i=0;i<7;i++){
        const ray=document.createElement("i")
        ray.style.setProperty("--angle",i*360/7+"deg")
        el.appendChild(ray)
      }
      if(active.length>=3)active.shift()?.remove()
      active.push(el);document.body.appendChild(el)
      const remove=()=>{el.remove();const index=active.indexOf(el);if(index>=0)active.splice(index,1)}
      el.addEventListener("animationend",remove,{once:true})
      window.setTimeout(remove,880)
    }
    sync()
    query.addEventListener("change",sync)
    window.addEventListener("lg:motion",sync)
    document.addEventListener("click",feedback,true)
    document.addEventListener("visibilitychange",sync)
    return ()=>{
      document.removeEventListener("click",feedback,true)
      document.removeEventListener("visibilitychange",sync)
      window.removeEventListener("lg:motion",sync)
      query.removeEventListener("change",sync)
      for(const el of active)el.remove()
    }
  },[])
}

export function Panel({label,summary,icon,children,kind,expanded=false}:{
  label:string;summary?:string;icon:ReactNode;children:ReactNode;kind:string;expanded?:boolean
}) {
  return <details className="design-panel" data-panel={kind} open={expanded||undefined}>
    <summary>{icon}<strong>{label}</strong>{summary&&<small>{summary}</small>}<ChevronDown aria-hidden/></summary>
    <div className="design-controls">{children}</div>
  </details>
}

export function Options<T extends string>({label,value,items,change,disabled}:{
  label:string;value:T;items:readonly (readonly [T,string])[];change:(v:T)=>void;disabled?:boolean
}) {
  return <Tabs value={value} onValueChange={s=>{const item=items.find(([key])=>key===s);if(item)change(item[0])}}>
    <TabsList className="option-list" aria-label={label}>
      {items.map(([key,name])=><TabsTrigger value={key} disabled={disabled} key={key}>{name}</TabsTrigger>)}
    </TabsList>
  </Tabs>
}

export function StudioSwitch({label,value,change,disabled}:{
  label:string;value:boolean;change:(v:boolean)=>void;disabled?:boolean
}) {
  const id=useId()
  return <Field orientation="horizontal" className="design-toggle">
    <FieldLabel htmlFor={id}>{label}</FieldLabel><Switch id={id} checked={value} onCheckedChange={change} disabled={disabled}/>
  </Field>
}

function Cue({pace,cascade,t}:{pace:Pace;cascade:boolean;t:Translate}){
  const scene=useRef<HTMLButtonElement>(null)
  const [play,replay]=useState(0)
  useEffect(()=>{
    const player=scene.current
    if(!player)return
    const media=motionQuery()
    const {duration,gap}=frameOptions(pace,media.matches,cascade)
    if(!duration||document.hidden)return
    const animations=Array.from(player.querySelectorAll<HTMLElement>("i")).map((node,i)=>{
      const angle=(i*22.5-90)*Math.PI/180
      const x=Math.cos(angle)*36,y=Math.sin(angle)*36
      return animate(node,{
        transform:["translate(0px,0px) scale(.2)","translate("+x+"px,"+y+"px) scale(1.55)","translate(0px,0px) scale(1)"],
        opacity:[.1,1,.75]
      },{duration:duration*.0018,delay:i*gap*.00056,ease:"easeOut"})
    })
    const cancel=()=>animations.forEach(animation=>animation.cancel())
    document.addEventListener("visibilitychange",cancel,{once:true});media.addEventListener("change",cancel,{once:true})
    return ()=>{cancel();document.removeEventListener("visibilitychange",cancel);media.removeEventListener("change",cancel)}
  },[pace,cascade,play])
  return <button ref={scene} type="button" className="motion-stage" aria-label={t("重播动效预览","Replay motion preview")} onClick={()=>replay(v=>v+1)}>
    <span className="motion-wheel" aria-hidden>{Array.from({length:16},(_,i)=><span key={i} style={{transform:"rotate("+i*22.5+"deg)"}}><i/></span>)}<Play/></span>
    <strong>{t("轻点重播","Tap to replay")}</strong>
  </button>
}

export function MotionPanel({t}:{t:Translate}){
  const [prefs,set]=useState(currentSettings)
  const [reduced,reduce]=useState(()=>motionQuery().matches)
  const {pace,cascade,touch}=prefs
  const paceItems:[Pace,string][]=[["quick",t("轻快","Fast")],["glide",t("流畅","Smooth")],["float",t("舒展","Slow")],["still",t("关闭","Off")]]
  const touchItems:[Touch,string][]=[["ring",t("涟漪","Ripple")],["prism",t("棱光","Prism")],["none",t("关闭","Off")]]
  function apply(patch:Partial<typeof prefs>){
    const value={...prefs,...patch}
    set(value)
    localStorage.setItem(key,JSON.stringify(value))
    localStorage.setItem("motion",value.pace==="still"?"off":"on")
    window.dispatchEvent(new Event("lg:motion"))
  }
  useEffect(()=>{
    const media=motionQuery()
    const change=()=>reduce(media.matches)
    media.addEventListener("change",change)
    return ()=>media.removeEventListener("change",change)
  },[])
  return <Panel kind="motion" label={t("界面动效","Interface motion")} summary={reduced?t("已减弱","Reduced"):paceItems.find(p=>p[0]===pace)?.[1]} icon={<Sparkles aria-hidden/>}>
    <Cue pace={pace} cascade={cascade} t={t}/>
    <Field><FieldLabel>{t("过渡节奏","Page transitions")}</FieldLabel>
      <Options label={t("过渡节奏","Page transitions")} value={pace} items={paceItems} change={pace=>apply({pace})}/></Field>
    <StudioSwitch label={t("依次入场","Stagger entrances")} value={cascade} disabled={pace==="still"} change={cascade=>apply({cascade})}/>
    <Field><FieldLabel>{t("点按反馈","Press feedback")}</FieldLabel>
      <Options label={t("点按反馈","Press feedback")} items={touchItems} value={touch} disabled={pace==="still"} change={touch=>apply({touch})}/></Field>
    <FieldDescription>{reduced?t("已遵循系统的减少动态效果设置，保留你的选择。","Reduce Motion is on. Your choices will be kept."):
      t("仅影响界面切换和点按光效。动态背景可单独设置。","Transitions and tap effects only. Background motion is set separately.")}</FieldDescription>
    <Button size="sm" type="button" variant="ghost" onClick={()=>apply(motionDefaults)}><RotateCcw data-icon="inline-start"/>{t("还原动效","Reset motion")}</Button>
  </Panel>
}
