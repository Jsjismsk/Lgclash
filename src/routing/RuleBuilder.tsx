import { useMemo, useState, useRef, type PointerEvent } from "react"
import { ArrowDown, ArrowUp, ChevronDown, GripVertical, ListPlus, Undo2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { Checkbox } from "../components/ui/checkbox"
import { Field,FieldDescription,FieldLabel } from "@/components/ui/field"
import { Pick } from "./RoutingEditor"
import { move,type Catalog,type Translate } from "./model"
import { patterns,ruleBatch,reviewRules,type Pattern } from "./ruleBatch"
import "./rule-builder.css"

export function RuleBuilder({t,value,set,catalog,disabled=false}:{
 t:Translate;value:string;set:(value:string)=>void;catalog:Catalog;disabled?:boolean
}){
 const [open,show]=useState(false)
 return <details className="rule-builder" onToggle={e=>show(e.currentTarget.open)}>
  <summary><ListPlus/>{t("批量添加与排序","Build and order rules")}<ChevronDown/></summary>
  {open&&<Editor t={t} value={value} set={set} catalog={catalog} disabled={disabled}/>}
 </details>
}

function Editor({t,value,set,catalog,disabled}:{
 t:Translate;value:string;set:(value:string)=>void;catalog:Catalog;disabled:boolean
}){
 const [kind,select]=useState<Pattern>("DOMAIN-SUFFIX")
 const [target,choose]=useState("DIRECT")
 const [noResolve,skip]=useState(false)
 const [input,edit]=useState("")
 const [page,turn]=useState(0)
 const [status,report]=useState("")
 const [undo,hold]=useState<{before:string;after:string}>()
 const [drag,mark]=useState<{from:number;to:number;id:number}>()
 const list=useRef<HTMLOListElement>(null)
 const check=useMemo(()=>reviewRules(value),[value])
 const batch=useMemo(()=>ruleBatch(kind,input,target,noResolve,value),[input,target,noResolve,kind,value])
 const rows=value?check.lines:[]
 const per=10
 const last=Math.max(0,Math.ceil(rows.length/per)-1), activePage=Math.min(page,last)
 const offset=activePage*per
 const ip=kind==="IP-CIDR"||kind==="IP-CIDR6"
 const choices=Array.from(new Set(["DIRECT","REJECT",...catalog.targets])).filter(n=>n&&!n.includes(","))
 const hints=patterns.map((p,i)=>[p,t(["域名后缀","完整域名","域名关键词","IPv4 网段","IPv6 网段","目标端口","进程名","规则集"][i],p)] as [string,string])
 const example=["example.org","api.example.org","cdn","192.0.2.0/24","2001:db8::/32","443","org.example.app",catalog.sources[0]||"Set"][patterns.indexOf(kind)]
 function commit(after:string,message:string){
  if(disabled||value===after)return
  hold({before:value,after});set(after);report(message)
 }
 function reorder(from:number,to:number){
  if(from===to||to<0||to>=rows.length)return
  commit(move(rows,from,to).join("\n"),t("已移至第 "+(to+1)+" 行","Moved to line "+(to+1)))
  turn(Math.floor(to/per))
 }
 function nearest(e:PointerEvent){
   const items=Array.from(list.current?.children??[])
   let best=0,dist=Infinity
   items.forEach((el,i)=>{
     const rect=el.getBoundingClientRect()
     const d=Math.abs(e.clientY-rect.top-rect.height/2)
     if(d<dist){best=i;dist=d}
   })
   return offset+best
 }
 if(disabled)return <FieldDescription>{t("开启配置覆写后可编辑。","Enable overrides to edit.")}</FieldDescription>
 return <div className="rule-builder-body">
  <div className="rule-row">
   <Field><FieldLabel>{t("匹配方式","Match")}</FieldLabel>
    <Pick value={kind} set={v=>{select(v as Pattern);edit("");report("")}} options={hints} label={t("规则类型","Rule type")}/></Field>
   <Field><FieldLabel>{t("策略","Policy")}</FieldLabel>
    <Pick value={target} set={choose} options={choices.map(n=>[n,n])} label={t("规则目标","Rule policy")}/></Field>
  </div>
  <Field>
   <FieldLabel>{t("每行一个匹配值","One value per line")}</FieldLabel>
   <Textarea aria-label={t("批量匹配值","Match values")} autoCapitalize="none" spellCheck={false}
    placeholder={example} value={input} rows={3} maxLength={20000} onChange={e=>{edit(e.target.value);report("")}}/>
   {kind==="RULE-SET" && !!catalog.sources.length&&<FieldDescription>{t("可用规则集 ","Known sources ")}{catalog.sources.slice(0,12).join(" · ")}</FieldDescription>}
   {ip&&<FieldLabel><Checkbox checked={noResolve} onCheckedChange={v=>skip(v===true)}/>{t("不触发 DNS 解析","Skip DNS resolution")}</FieldLabel>}
  </Field>
  {batch.rules.length>0&&<div className="rule-preview"><code>{batch.rules.slice(0,3).join("\n")}</code>
    {batch.rules.length>3&&<small>+ {batch.rules.length-3}</small>}</div>}
  {!!batch.bad.length&&<p role="alert">{t("检查这些行的格式或范围 ","Check format or range on lines ")}{batch.bad.slice(0,12).join(", ")}</p>}
  {!!batch.repeats&&<small>{t("跳过重复项 ","Skipped duplicates ")}{batch.repeats}</small>}
  {batch.rules.length>100&&<p role="alert">{t("每批最多添加 100 行。","Add up to 100 rows at a time.")}</p>}
  <div className="quality-actions">
   <Button type="button" size="sm" disabled={!!batch.bad.length||!batch.rules.length||batch.rules.length>100||!choices.includes(target)}
     onClick={()=>{commit([...batch.rules,value].filter(Boolean).join("\n"),t("已置顶，请保存覆写后生效。","Prepended. Save overrides to apply."));turn(0);edit("")}}>
     {t("批量置顶","Prepend")} · {batch.rules.length}</Button>
   {undo?.after===value&&<Button type="button" size="sm" variant="ghost" onClick={()=>{set(undo.before);hold(undefined);report("")}}><Undo2/>{t("撤销一步","Undo")}</Button>}
  </div>
  <small role="status">{status}</small>
  {check.terminal>=0&&<FieldDescription>{t("第 "+(check.terminal+1)+" 行有 MATCH，后面的 "+check.shadowed+" 条前置规则及原配置规则将无法匹配。","MATCH on line "+(check.terminal+1)+" shadows "+check.shadowed+" later entries and the original rules.")}</FieldDescription>}
  {!!check.duplicates.length&&<Button type="button" variant="outline" size="sm" onClick={()=>{
    const duplicates=new Set(check.duplicates)
    commit(rows.filter((_,i)=>!duplicates.has(i)).join("\n"),t("已去重，保留首次匹配。","Kept first occurrences."))
  }}>{t("移除完全重复项","Remove duplicates")} · {check.duplicates.length}</Button>}
  {rows.length>0&&<>
   <FieldDescription>{t("拖动手柄调整顺序，跨页可用箭头。保存时由内核检查完整规则。","Drag handles or use the arrows to move across pages. The core checks complete rules on save.")}</FieldDescription>
   <ol ref={list}>{rows.slice(offset,offset+per).map((line,i)=>{
    const n=i+offset
    return <li key={n} data-to={drag?.to===n}>
      <Button variant="ghost" type="button" size="icon-sm" style={{touchAction:"none"}} aria-label={t("拖动规则 ","Drag rule ")+(n+1)}
       onPointerDown={e=>{if(e.isPrimary&&e.button===0){e.currentTarget.setPointerCapture(e.pointerId);mark({from:n,to:n,id:e.pointerId})}}}
       onPointerMove={e=>{if(drag?.id===e.pointerId){const to=nearest(e);if(drag.to!==to)mark({...drag,to})}}}
       onPointerUp={e=>{if(drag?.id===e.pointerId){reorder(n,nearest(e));mark(undefined)}}}
       onLostPointerCapture={()=>mark(undefined)} onPointerCancel={()=>mark(undefined)}><GripVertical/></Button>
      <code>{n+1} · {line}</code>
      <Button type="button" size="icon-sm" variant="ghost" aria-label={t("上移规则 ","Move rule up ")+(n+1)} disabled={!n} onClick={()=>reorder(n,n-1)}><ArrowUp/></Button>
      <Button type="button" size="icon-sm" variant="ghost" aria-label={t("下移规则 ","Move rule down ")+(n+1)} disabled={n===rows.length-1} onClick={()=>reorder(n,n+1)}><ArrowDown/></Button>
    </li>
   })}</ol>
   {last>0&&<div className="route-line"><Button size="sm" variant="ghost" type="button" disabled={!activePage} onClick={()=>turn(activePage-1)}>{t("上一页","Back")}</Button>
   <small>{activePage+1}/{last+1}</small>
   <Button size="sm" variant="ghost" type="button" disabled={activePage===last} onClick={()=>turn(activePage+1)}>{t("下一页","Next")}</Button></div>}
  </>}
 </div>
}
