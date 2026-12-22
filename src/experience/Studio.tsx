import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { animate } from "motion/mini"
import { ChevronDown, Sparkles, RotateCcw } from "@/icons"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import type { Translate } from "../routing/model"
import { readMotionSettings, motionDefaults, frameOptions, raysFor, type Pace, type Touch } from "./rhythm"
import "./studio.css"
import "./press.css"

export type { Translate }
const key="lg.visual.rhythm"
const motionQuery=()=>matchMedia("(prefers-reduced-motion: reduce)")
function currentSettings(){
  const prefs=readMotionSettings(localStorage.getItem(key))
  return localStorage.getItem("motion")==="off"?{...prefs,pace:"still" as const}:prefs
}
export function pageMotion(){
  const {pace,cascade}=currentSettings()
  return frameOptions(pace,motionQuery().matches,cascade,document.documentElement.dataset.frameBudget==="still")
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
      if((e.detail===0&&(!options.keyboard||!e.isTrusted))||query.matches||options.pace==="still"||options.touch==="none"||document.hidden)return
      const target=e.target instanceof Element ? e.target.closest("button,a,[role=tab],[role=switch],[role=radio],[role=menuitem]"):null
      if(!target || target.closest("[inert],:disabled,[aria-disabled=true],.orb-control,[data-silent]"))return
      if(root.dataset.frameBudget==="still"&&target.closest("[data-glass-host]"))return
      const el=document.createElement("div")
      el.className="tap-light "+options.touch
      el.setAttribute("aria-hidden","true")
      el.dataset.glassSkip=""
      const rect=options.origin==="control"||e.detail===0?target.getBoundingClientRect():null
      const x=rect?rect.left+rect.width/2:e.clientX
      const y=rect?rect.top+rect.height/2:e.clientY
      const size=options.radius==="small"?.68:options.radius==="large"?1.34:1
      el.style.transform="translate3d("+x+"px,"+y+"px,0) scale("+size+")"
      el.dataset.hue=options.hue
      const rays=raysFor(options.touch)
      for(let i=0;i<rays;i++){
        const ray=document.createElement("i")
        ray.style.setProperty("--angle",i*360/rays+"deg")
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
  const transition=useRef<ReturnType<typeof animate>|null>(null)
  useEffect(()=>()=>transition.current?.cancel(),[])
  return <details className="design-panel" data-panel={kind} open={expanded||undefined} onToggle={event=>{
    transition.current?.cancel()
    const box=event.currentTarget
    const {duration}=pageMotion()
    const body=box.querySelector<HTMLElement>(".design-controls")
    if(box.open && duration && body && !document.hidden){
      transition.current=animate(body,{opacity:[.2,1],transform:["translateY(-5px)","translateY(0)"]},
        {duration:Math.min(.24,duration/1600),ease:"easeOut"})
    }
  }}>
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

export function MotionPanel({t}:{t:Translate}){
  const [prefs,set]=useState(currentSettings)
  const [reduced,reduce]=useState(()=>motionQuery().matches)
  const {pace,cascade,touch}=prefs
  const paceItems:[Pace,string][]=[["quick",t("轻快","Fast")],["glide",t("流畅","Smooth")],["float",t("舒展","Slow")],["still",t("关闭","Off")]]
  const touchItems:[Touch,string][]=[["ring",t("涟漪","Ripple")],["prism",t("棱光","Prism")],["arc",t("光弧","Arc")],["stars",t("星屑","Stars")],["none",t("关闭","Off")]]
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
    <Field><FieldLabel>{t("过渡节奏","Page transitions")}</FieldLabel>
      <Options label={t("过渡节奏","Page transitions")} value={pace} items={paceItems} change={pace=>apply({pace})}/>
      <FieldDescription>{t("轻快缩短位移和等待，流畅适合日常切页，舒展的移动幅度更大。关闭后不再播放切页和额外点按光效。","Fast moves less and finishes sooner. Smooth balances speed and distance. Slow travels farther. Off disables transitions and extra press effects.")}</FieldDescription>
    </Field>
    <Field><StudioSwitch label={t("依次入场","Stagger entrances")} value={cascade} disabled={pace==="still"} change={cascade=>apply({cascade})}/>
      <FieldDescription>{t("开启时，可见内容从上到下依次出现。关闭时，各区域同时进入。","On reveals visible sections from top to bottom. Off brings them in together.")}</FieldDescription></Field>
    <Field data-press-picker=""><FieldLabel>{t("点按反馈","Press feedback")}</FieldLabel>
      <Options label={t("点按反馈","Press feedback")} items={touchItems} value={touch} disabled={pace==="still"} change={touch=>apply({touch})}/>
      <FieldDescription>{t("涟漪向外扩散一圈，棱光放射七束短光，光弧沿圆周旋转，星屑散开后消失。关闭后保留控件本身的反馈。","Ripple expands a ring. Prism sends out seven rays. Arc rotates three light trails. Stars scatter and fade. Off keeps the control’s own feedback.")}</FieldDescription>
    </Field>
    {touch!=="none"&&pace!=="still"&&<>
      <Field><FieldLabel>{t("光效大小","Effect size")}</FieldLabel>
        <Options label={t("光效大小","Effect size")} value={prefs.radius} change={radius=>apply({radius})}
          items={[["small",t("小","Small")],["normal",t("中","Medium")],["large",t("大","Large")]] as const}/>
      </Field>
      <Field><FieldLabel>{t("光效配色","Press colors")}</FieldLabel>
        <Options label={t("光效配色","Press colors")} value={prefs.hue} change={hue=>apply({hue})}
          items={[["palette",t("主题色组","Palette")],["single",t("主色","Primary")],["split",t("上传与下载","Up and down")]] as const}/>
        <FieldDescription>{t("光效跟随当前主题。涟漪只使用其中一个颜色。","Colors follow the theme. Ripple uses one color.")}</FieldDescription>
      </Field>
      <Field><FieldLabel>{t("光效位置","Origin")}</FieldLabel>
        <Options label={t("光效位置","Origin")} value={prefs.origin} change={origin=>apply({origin})}
         items={[["tap",t("点按位置","Pointer")],["control",t("控件中心","Center")]] as const}/>
      </Field>
      <Field><StudioSwitch label={t("键盘点按反馈","Keyboard feedback")} value={prefs.keyboard} change={keyboard=>apply({keyboard})}/>
        <FieldDescription>{t("用键盘触发按钮时，光效从控件中心展开。","Activating a button with the keyboard starts the effect at its center.")}</FieldDescription></Field>
    </>}
    <FieldDescription>{reduced?t("已遵循系统的减少动态效果设置，保留你的选择。","Reduce Motion is on. Your choices will be kept."):
      t("背景和光球外环的动画单独设置。","Background and orb rotation have separate controls.")}</FieldDescription>
    <Button size="sm" type="button" variant="ghost" onClick={()=>apply(motionDefaults)}><RotateCcw data-icon="inline-start"/>{t("还原动效","Reset motion")}</Button>
  </Panel>
}
