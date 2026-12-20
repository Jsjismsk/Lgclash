import { useState } from "react"
import { ArrowDownUp, Bookmark, Pencil, Trash2, Undo2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { FieldDescription } from "@/components/ui/field"
import { pathsFrom,inspectPath,pathKey,maxPaths,type SavedPath } from "./chainLibrary"
import type { Translate } from "./model"
import "./chain-shelf.css"

export function ChainShelf({id,hops,nodes,t,load}:{
 id:string;hops:string[];nodes:string[];t:Translate;load:(next:string[])=>void
}){
 const key=pathKey(id)
 const [saved,setSaved]=useState(()=>{try{return pathsFrom(localStorage.getItem(key))}catch{return []}})
 const [note,report]=useState("")
 const [name,typeName]=useState("")
 const [editing,edit]=useState("")
 const [removing,ask]=useState("")
 const [undo,remember]=useState<{before:string[];after:string[]}>()
 const text=name.trim()
 const sameName=saved.some(p=>p.name===text&&p.name!==editing)
 const {ready}=inspectPath(hops,nodes)
 const enabled=id&&text&&!sameName&&(editing||ready&&saved.length<maxPaths)
 function write(next:SavedPath[]){
   try{
     if(next.length)localStorage.setItem(key,JSON.stringify(next))
     else localStorage.removeItem(key)
     setSaved(next);typeName("");edit("");ask("")
     report(t("本机方案库已更新。","Local collection updated."))
   }catch{report(t("无法写入本机存储。","Could not save on this device."))}
 }
 function replace(next:string[]){
   remember({before:hops,after:next})
   load(next.slice())
   report(t("只修改了草稿，保存覆写后生效。","Draft only. Save overrides to apply."))
 }
 return <div className="chain-shelf">
  <div className="quality-actions">
    <Button size="sm" variant="outline" type="button" disabled={hops.length<2} onClick={()=>replace(hops.slice().reverse())}>
      <ArrowDownUp data-icon="inline-start"/>{t("反转顺序","Reverse")}</Button>
    {undo&&JSON.stringify(undo.after)===JSON.stringify(hops)&&<Button type="button" variant="ghost" size="sm"
     onClick={()=>{load(undo.before);remember(undefined);report("")}}><Undo2/>{t("撤销更换","Undo change")}</Button>}
  </div>
  <details>
   <summary><Bookmark/>{t("本机链路方案","Saved paths")} · {saved.length}/{maxPaths}</summary>
   <div className="route-stack">
    <FieldDescription>{t("仅保存方案名和节点名，按配置分开存放。载入只修改草稿，删除配置也会清除对应方案。","Only labels and node names are stored for this profile. Loading edits the draft. Deleting a profile also clears its paths.")}</FieldDescription>
    <div className="route-line">
      <Input value={name} maxLength={40} onChange={e=>{typeName(e.target.value);report("")}} placeholder={t("方案名称","Path name")} aria-label={t("方案名称","Path name")} autoComplete="off"
        onKeyDown={e=>{if(e.key==="Enter")e.preventDefault()}}/>
      <Button type="button" size="sm" disabled={!enabled} onClick={()=>{
        if(!enabled)return
        write(editing?saved.map(p=>p.name===editing?{...p,name:text}:p):[{name:text,hops:hops.slice()},...saved])
      }}>{editing?t("确认改名","Rename"):t("收藏当前","Save path")}</Button>
    </div>
    {editing&&<Button type="button" size="sm" variant="ghost" onClick={()=>{edit("");typeName("")}}>{t("取消改名","Cancel rename")}</Button>}
    {sameName&&<small role="alert">{t("方案名已存在。","Name already used.")}</small>}
    {!editing&&!ready&&<small>{t("选择 2 到 8 个不重复且可用的节点后即可收藏。","Save 2–8 distinct available nodes.")}</small>}
    {saved.map(p=>{
      const item=inspectPath(p.hops,nodes)
      const removingThis=removing===p.name
      return <section key={p.name}>
       <strong>{p.name}</strong>
       <p>{p.hops.join(" → ")}</p>
       {!item.ready&&<small>{t("缺少节点 ","Missing ")}{item.missing.join(" · ")}</small>}
       <div className="quality-actions">
        <Button type="button" variant="outline" size="sm" onClick={()=>replace(p.hops)}
          disabled={!item.ready||JSON.stringify(p.hops)===JSON.stringify(hops)}>{t("载入","Load")}</Button>
        <Button type="button" variant="ghost" size="icon-sm" aria-label={t("重命名 ","Rename ")+p.name} onClick={()=>{edit(p.name);typeName(p.name);ask("");report("")}}><Pencil/></Button>
        <Button type="button" variant="ghost" size="sm" aria-label={(removingThis?t("确认删除 ","Confirm removal of "):t("删除 ","Remove "))+p.name}
          onClick={()=>removingThis?write(saved.filter(v=>v.name!==p.name)):ask(p.name)}><Trash2/>{removingThis&&t("确认删除","Confirm")}</Button>
        {removingThis&&<Button type="button" size="sm" variant="ghost" onClick={()=>ask("")}>{t("取消","Cancel")}</Button>}
       </div>
      </section>
    })}
   </div>
  </details>
  {!!note&&<small role="status">{note}</small>}
 </div>
}
