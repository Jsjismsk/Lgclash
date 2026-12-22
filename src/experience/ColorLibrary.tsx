import { useId,useState } from "react"
import { ArrowRightLeft, BookHeart, Bookmark, RotateCw, Undo2, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Field,FieldLabel,FieldDescription } from "@/components/ui/field"
import { Textarea } from "@/components/ui/textarea"
import { Panel,type Translate } from "./Studio"
import { colorShelves, library, parseSwatches, rotateColors } from "./colorBook"
import "./color-library.css"

export const shelfKey="lg.visual.colors"
function Ribbon({colors}:{colors:string[]}) {
  return <span aria-hidden className="color-ribbon">{colors.map((value,i)=><i key={i} style={{backgroundColor:value}}/>)}</span>
}
export function ColorLibrary({t,colors,apply,busy=false}:{
  t:Translate;colors:string[];apply:(colors:string[])=>void;busy?:boolean
}){
  const [shelf,save]=useState(()=>colorShelves(localStorage.getItem(shelfKey)))
  const [buffer,edit]=useState<string>()
  const [previous,remember]=useState<string[]>()
  const input=useId()
  const selected=colors.join(" ")
  const text=buffer??selected
  const matched=parseSwatches(text)
  const starred=shelf.some(c=>c.join(" ")===selected)
  function use(colorsNext:string[]){
    if(busy)return
    remember(colors);edit(undefined);apply(colorsNext.slice())
  }
  function writeShelf(next:string[][]){
    const trimmed=next.slice(0,8)
    save(trimmed)
    localStorage.setItem(shelfKey,JSON.stringify(trimmed))
  }
  const preset=library.find(p=>p.colors.join(" ")===selected)
  return <Panel kind="library" label={t("配色库","Color library")} icon={<BookHeart/>} summary={preset?t(preset.zh,preset.en):t("自定义","Custom")}>
    <div className="color-packs">{library.map(p=>
      <Button variant="ghost" type="button" className="color-pack" key={p.en} disabled={busy}
        aria-pressed={p===preset} onClick={()=>use(p.colors)}>
        <Ribbon colors={p.colors}/><span>{t(p.zh,p.en)}</span>
      </Button>)}</div>
    <small className="design-note">{t("配色库只替换主色组，保留各用途的独立颜色。","Presets replace the primary palette only. Individual colors stay unchanged.")}</small>
    <div className="color-row"><strong>{t("当前主色","Primary colors")}</strong>
      <Button type="button" size="sm" variant="outline" aria-pressed={starred}
        onClick={()=>writeShelf(starred?shelf.filter(x=>x.join(" ")!==selected):[colors,...shelf])}>
        <Bookmark data-icon="inline-start"/>{starred?t("已收藏","Saved"):t("收藏配色","Save colors")}</Button>
    </div>
    <Ribbon colors={colors}/>
    <div className="color-row">
      <Button type="button" variant="outline" size="sm" disabled={busy||colors.length<2} onClick={()=>use(rotateColors(colors))}><RotateCw data-icon="inline-start"/>{t("轮换","Rotate")}</Button>
      <Button type="button" variant="outline" size="sm" disabled={busy||colors.length<2} onClick={()=>use([...colors].reverse())}><ArrowRightLeft data-icon="inline-start"/>{t("反转","Reverse")}</Button>
      <Button type="button" variant="ghost" size="sm" disabled={busy||!previous} onClick={()=>{if(previous)use(previous)}}><Undo2 data-icon="inline-start"/>{t("撤回","Undo")}</Button>
    </div>
    {!!shelf.length&&<div className="shelf-rows">
      <small className="design-note">{t("本机收藏，保留最近八组","On this device, last eight sets")}</small>
      {shelf.map((set,i)=><div className="color-row" key={set.join()}>
        <Button variant="ghost" type="button" aria-label={t("应用收藏 ","Use saved palette ")+(i+1)} disabled={busy} onClick={()=>use(set)}><Ribbon colors={set}/></Button>
        <Button variant="ghost" size="icon-sm" type="button" aria-label={t("移除收藏 ","Remove saved palette ")+(i+1)} onClick={()=>writeShelf(shelf.filter(c=>c!==set))}><X/></Button>
      </div>)}
    </div>}
    <Field data-invalid={!matched}>
      <FieldLabel htmlFor={input}>{t("配色代码","Palette code")}</FieldLabel>
      <Textarea id={input} aria-invalid={!matched} rows={2} autoCapitalize="none" autoCorrect="off" spellCheck={false}
        maxLength={128} value={text} onFocus={e=>e.currentTarget.select()} onChange={e=>edit(e.target.value)}/>
      {matched && buffer!=null && <Ribbon colors={matched}/>}
      <FieldDescription>{matched?t("可复制当前色值，或粘贴 1–7 个六位 HEX 颜色，用空格或逗号分隔。","Copy these values, or paste 1–7 six-digit hex colors separated by spaces or commas."):
        t("请检查色值和数量，例如 #137677 #ddbf77。","Check color values and count. Try #137677 #ddbf77.")}</FieldDescription>
    </Field>
    <div className="color-row">
      <Button type="button" variant="ghost" disabled={buffer==null} onClick={()=>edit(undefined)}>{t("取消编辑","Discard")}</Button>
      <Button type="button" disabled={busy || !matched || matched.join(" ")===selected} onClick={()=>{if(matched)use(matched)}}>{t("应用色值","Apply colors")}</Button>
    </div>
  </Panel>
}
