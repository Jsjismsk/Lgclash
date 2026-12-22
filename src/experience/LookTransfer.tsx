import { useId,useRef,useState } from "react"
import { Check,Copy,Download,Share2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Field,FieldDescription,FieldLabel } from "@/components/ui/field"
import { Pick } from "../routing/RoutingEditor"
import { backgroundLabels } from "../theme/backgroundCatalog"
import type { Look, NamedLook } from "./lookbook"
import { decodeLook,encodeLook,limit } from "./lookCode"
import { Options,type Translate } from "./Studio"
import "./look-transfer.css"

type Props={t:Translate;items:NamedLook[];current:Look|null;busy:boolean;save:(item:NamedLook)=>void;apply:(item:Look)=>Promise<void>}

export function LookTransfer(props:Props) {
 const [expanded,show]=useState(false)
 return <details className="look-transfer" onToggle={e=>show(e.currentTarget.open)}>
  <summary><Share2/>{props.t("分享与导入外观","Share and import")}</summary>
  {expanded&&<Transfer {...props}/>}
 </details>
}

function Transfer({items,current,save,t,busy,apply}:Props){
 const id=useId()
 const copyBox=useRef<HTMLTextAreaElement>(null)
 const [page,go]=useState<"export"|"import">(current?"export":"import")
 const [choice,pick]=useState("")
 const [input,write]=useState("")
 const [title,name]=useState("")
 const [mode,set]=useState<"all"|"palette">("all")
 const [notice,say]=useState("")
 const saved=items.find(l=>l.name===choice)
 const look=page==="export"?saved??current:decodeLook(input)
 const text=look?encodeLook(look):""
 const label=title.trim()
 const repeated=items.some(p=>p.name===label)
 const equal=current&&look&&text===encodeLook(current)
 const patch=look&&(mode==="palette"&&current?{...current,colors:look.colors,roles:look.roles}:look)
 const unchanged=patch&&current&&encodeLook(patch)===encodeLook(current)
 const options:[string,string][]=[["-",t("当前外观","Current look")],...items.map((p):[string,string]=>["n"+p.name,p.name])]
 const changes=current&&look?Object.entries(current.visual).filter(([k,v])=>look.visual[k as keyof Look["visual"]]!==v).length:0
 return <div className="look-transfer-grid">
  <Options label={t("外观码操作","Look code")} value={page} change={v=>{go(v);say("")}} items={[["export",t("导出","Export")],["import",t("导入","Import")]] as const}/>
  <FieldDescription>{t("外观码仅含内置背景、色板、图标、排版和布局。没有方案名称、照片、订阅或代理凭据。","Only built-in backgrounds, palette, icons, text and layout options are included. No look name, photos, subscriptions or credentials.")}</FieldDescription>
  {page==="export"?<>
    {!!items.length&&<Pick label={t("导出对象","Export source")} value={saved?"n"+saved.name:"-"} options={options} set={s=>{pick(s.slice(1));say("")}}/>}
    {look?<Field>
     <FieldLabel htmlFor={id}>{t("外观码","Look code")}</FieldLabel>
     <Textarea ref={copyBox} className="look-out" readOnly id={id} rows={3} value={text} onFocus={e=>e.currentTarget.select()}/>
     <Button variant="outline" type="button" size="sm" onClick={async()=>{
       try{await navigator.clipboard.writeText(text);say(t("外观码已复制。","Copied."))}
       catch{copyBox.current?.focus();copyBox.current?.select();say(t("请在文本框中手动复制。","Select and copy the text manually."))}
     }}><Copy/>{t("复制外观码","Copy code")}</Button>
    </Field>:<p>{t("选择一个内置背景或已保存方案再导出。","Choose a built-in wallpaper or saved look.")}</p>}
  </>:<Field>
    <FieldLabel htmlFor={id}>{t("粘贴外观码","Paste a look code")}</FieldLabel>
    <Textarea className="look-in" id={id} rows={3} value={input} autoCapitalize="none" autoComplete="off" spellCheck={false} maxLength={limit+1}
      placeholder="Lg1~…" onChange={e=>{write(e.target.value);say("")}}/>
    {!!input&&!look&&<p role="alert">{t("外观码不完整或版本不支持，未作更改。","Incomplete or unsupported code. No changes made.")}</p>}
  </Field>}
  {look&&<div className="look-palette">
   <div>{look.colors.map((color,i)=><i key={i} style={{background:color}} title={color}/>)}</div>
   <strong>{look.background==="solid"?t("纯色","Solid"):t(backgroundLabels[look.background],look.background)}</strong>
   <small>{t(look.colors.length+" 色",look.colors.length+" colors")}{current&&" · "+(equal?t("与当前一致","Identical"):
     t(changes+" 项图标、排版或布局设置有变化",changes+" icon, text or layout settings differ"))}</small>
   <code>{look.colors.join("  ")}</code>
   {look.roles&&<small>{t("含 6 个独立用途色","Includes six single-purpose colors")}</small>}
  </div>}
  {page==="import"&&look&&<>
    {current?<><Options label={t("应用范围","Apply")} value={mode} change={v=>{set(v);say("")}} items={[["all",t("整套方案","Full look")],["palette",t("只用配色","Colors only")]] as const}/>
    <Button type="button" className="apply-look" disabled={busy||!!unchanged} onClick={async()=>{if(patch){say("");await apply(patch)}}}><Check/>{t("应用外观","Apply look")}</Button></>:
    <FieldDescription>{t("当前为自选照片。可先存到方案库，再从方案库应用。","Save the code to your collection before replacing a custom photo.")}</FieldDescription>}
    <div className="route-line">
      <Input aria-label={t("导入方案名称","Imported look name")} placeholder={t("本机方案名","Local name")} maxLength={40} value={title} onChange={e=>name(e.target.value)}/>
      <Button type="button" size="sm" variant="outline" disabled={busy||!label||repeated||items.length>=8}
        onClick={()=>{save({...look,name:label});name("");say(t("已加入本机方案库。","Saved to this device."))}}><Download/>{t("存为方案","Save as")}</Button>
    </div>
    {(repeated||items.length>=8)&&<small>{repeated?t("请换一个名称。","Use a different name."):t("已存满八套，请先删除旧方案。","All eight slots are in use.")}</small>}
  </>}
  {notice&&<small role="status">{notice}</small>}
 </div>
}
