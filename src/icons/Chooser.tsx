import {memo} from "react"
import {House,Waypoints,FileSliders,Settings2,LayoutGrid,GitBranch,FileText,Activity} from "lucide-react"
import {Button} from "@/components/ui/button"
import {family,iconSets,styleNames,type IconSet} from "./sets"
import {applyIconSet,previewGlyph,useIconSet,type Glyph} from "./render"
import previews from "./previews.json"
import type {Translate} from "../routing/model"
import "./chooser.css"

const mobile=[House,Waypoints,FileSliders,Settings2]
const desktop=[LayoutGrid,GitBranch,FileText,Activity]
const Samples=memo(function Samples({id,mac}:{id:IconSet;mac:boolean}){
  return <span aria-hidden="true" className="set-examples">
    {id==="lucide"?(mac?desktop:mobile).map((Icon,i)=><Icon key={i}/>):
      Object.entries(previews[id]).slice(mac?4:0,mac?8:4).map(([name,glyph])=>
        <span key={name}>{previewGlyph(glyph as Glyph)}</span>)}
  </span>
})

export function IconChooser({value,change,t,mac}:{value:IconSet;mac:boolean;change:(value:IconSet)=>void;t:Translate}){
  const loaded=useIconSet()
  const label=t("界面图标","Interface icons")
  return <section className="set-chooser" aria-label={label}>
    <div><strong>{label}</strong><small>{family[value]} · {t(...styleNames[value])}</small></div>
    <p className="design-note">{t("切换导航、按钮和菜单图标。保留应用标识、策略组与进程原图。","Switch navigation, buttons and menus. App branding, group images and process icons are preserved.")}</p>
    <div className="icon-set-grid" role="group" aria-label={label}>
      {iconSets.map(id=><Button key={id} type="button" variant="outline" aria-pressed={value===id}
        data-icon-choice={id} aria-label={family[id]+" · "+t(...styleNames[id])}
        onClick={()=>{if(id!==value)change(id);else if(loaded.error)void applyIconSet(id)}}>
        <Samples id={id} mac={mac}/>
        <span>{family[id]}</span>
        <small>{t(...styleNames[id])}</small>
      </Button>)}
    </div>
    {loaded.error&&<p role="alert">{t("图标加载失败，暂用默认图标。点按所选图标可重试。","Default icons are in use. Tap the selected set to retry.")}</p>}
  </section>
}
