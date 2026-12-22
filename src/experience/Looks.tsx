import { useId,useState } from "react"
import { BookmarkPlus, Camera, Check, Moon, PenLine, Sun, Trash2, Undo2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Field,FieldLabel,FieldDescription } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import type { RoleColors } from "../theme/palette"
import { backgroundLabels } from "../theme/backgroundCatalog"
import { LookTransfer } from "./LookTransfer"
import { Panel,StudioSwitch,type Translate } from "./Studio"
import { parseLook,readLooks,shelf,type Look,type NamedLook } from "./lookbook"
import { saveVisual,useVisual } from "./preferencesReact"
import { useHours,changeHours } from "./useDaylight"
import "./looks.css"

export function Looks({t,colors,roles,value,apply,busy=false}:{
 t:Translate;colors:string[];roles:RoleColors;value:string;busy?:boolean;apply:(look:Look)=>void|Promise<void>
}) {
 const [items,show]=useState(()=>readLooks(localStorage.getItem(shelf)))
 const visual=useVisual()
 const schedule=useHours()
 const id=useId()
 const [input,type]=useState("")
 const [renaming,rename]=useState("")
 const [removing,remove]=useState("")
 const [undo,remember]=useState<Look>()
 const [error,fail]=useState(false)
 const [invalid,setInvalid]=useState(false)
 const current=parseLook({background:value,colors,roles,visual})
 const name=input.trim()
 const duplicate=items.some(v=>v.name===name&&v.name!==renaming)
 function store(next:NamedLook[]){
   localStorage.setItem(shelf,JSON.stringify(next));show(next);type("");rename("");remove("")
 }
 function save(){
   if(!name||duplicate)return
   if(renaming)store(items.map(p=>p.name===renaming?{...p,name}:p))
   else if(current&&items.length<8)store([{...current,name},...items])
 }
 async function restore(look:Look) {
   fail(false)
   try{await apply(look);saveVisual(look.visual);remember(current??undefined)}
   catch{fail(true)}
 }
 return <Panel kind="looks" label={t("外观方案与日夜","Looks and daylight")} icon={<Camera/>} summary={t(items.length+" 组",items.length+" saved")}>
   <Field>
     <FieldLabel htmlFor={id}>{renaming?t("重命名方案","Rename look"):t("保存当前外观","Save this look")}</FieldLabel>
     <div className="route-line">
       <Input id={id} maxLength={40} autoComplete="off" placeholder={t("输入方案名称","Name")} value={input}
         aria-invalid={duplicate} onChange={e=>type(e.target.value)}/>
       <Button size="sm" type="button" disabled={!name||duplicate||(!renaming&&(!current||items.length>=8))} onClick={save}>
         {renaming?<Check data-icon="inline-start"/>:<BookmarkPlus data-icon="inline-start"/>}
         {renaming?t("确认名称","Rename"):t("保存方案","Save look")}</Button>
     </div>
     {renaming&&<Button type="button" variant="ghost" onClick={()=>{type("");rename("")}}>{t("取消重命名","Cancel rename")}</Button>}
     <FieldDescription>{duplicate?t("该名称已使用。","Name already in use."):!current?t("请先选择内置背景。相册图片不会加入方案。","Choose a built-in wallpaper. Photos stay outside looks."):
       t("最多八组，保存内置背景、色板、图标和菜单布局。","Save up to eight sets of built-in wallpapers, colors, icons and menu layouts.")}</FieldDescription>
   </Field>
   <LookTransfer t={t} current={current} busy={busy} items={items} save={item=>store([item,...items])} apply={restore}/>
   {items.map(item=><div className="look-row" key={item.name}>
    <Button type="button" variant="ghost" disabled={busy} aria-label={t("应用方案 ","Apply look ")+item.name} onClick={()=>void restore(item)}>
      <i aria-hidden style={{background:item.colors.length===1?item.colors[0]:"linear-gradient(145deg,"+item.colors.join(",")+")"}}/>
      <span><strong>{item.name}</strong><small>{item.background==="solid"?t("纯色","Solid"):t(backgroundLabels[item.background],item.background)}</small></span>
    </Button>
    <Button type="button" variant="ghost" size="icon-sm" aria-label={t("重命名 ","Rename ")+item.name}
      onClick={()=>{type(item.name);rename(item.name);document.getElementById(id)?.focus()}}><PenLine/></Button>
    <Button type="button" variant="ghost" size="icon-sm" aria-label={t("删除方案 ","Remove look ")+item.name}
      onClick={()=>remove(removing===item.name?"":item.name)}><Trash2/></Button>
    {removing===item.name&&<div className="route-line">
     <Button type="button" variant="ghost" onClick={()=>remove("")}>{t("取消","Cancel")}</Button>
     <Button type="button" variant="destructive" onClick={()=>store(items.filter(x=>x.name!==item.name))}>{t("确认删除方案","Delete look")}</Button></div>}
   </div>)}
   {undo&&<Button type="button" variant="outline" disabled={busy} onClick={()=>void restore(undo)}><Undo2 data-icon="inline-start"/>{t("恢复上一方案","Previous look")}</Button>}
   {error&&<p role="alert">{t("应用失败，请稍后重试。","Could not apply this look.")}</p>}
   <StudioSwitch label={t("定时切换深浅色","Scheduled appearance")} value={schedule.enabled} change={enabled=>changeHours({enabled})}/>
   {schedule.enabled&&<div className="route-columns">{(["day","night"] as const).map(k=>
     <Field key={k}><FieldLabel htmlFor={id+k}>{k==="day"?<><Sun/>{t("浅色","Light")}</>:<><Moon/>{t("深色","Dark")}</>}</FieldLabel>
       <Input type="time" id={id+k} value={schedule[k]} onChange={e=>{
        const v=e.target.value;const bad=!v||v===schedule[k==="day"?"night":"day"];setInvalid(bad)
        if(!bad)changeHours({[k]:v})
       }}/></Field>)}</div>}
   <FieldDescription>{schedule.enabled&&invalid?t("请选择两个不同的时间。","Choose two different times."):t("按本地时间切换，支持跨午夜。关闭后恢复原先的模式。","Uses local time and works across midnight. Turning it off restores the manual mode.")}</FieldDescription>
 </Panel>
}
