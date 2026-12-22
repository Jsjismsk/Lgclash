import {IconChooser} from "../icons/Chooser"
import {family} from "../icons/sets"
import {useState} from "react"
import {FileSliders,House,PenTool,Settings2,Waypoints,RotateCcw,LayoutGrid,GitBranch,FileText,Activity} from "@/icons"
import {Button} from "@/components/ui/button"
import {Field,FieldLabel} from "@/components/ui/field"
import {Options,Panel,type Translate} from "./Studio"
import {initialVisual} from "./preferences"
import {saveVisual,useVisual} from "./preferencesReact"
import "./glyphs.css"

export function GlyphPanel({t,mac=false}:{t:Translate;mac?:boolean}){
  const p=useVisual()
  const [view,select]=useState(1)
  const shapes=mac?[LayoutGrid,GitBranch,FileText,Activity]:[House,Waypoints,FileSliders,Settings2]
  const looks=[["wire",t("轮廓","Outline")],["duo",t("双色","Duotone")],["lens",t("镜片","Lens")]] as const
  const {iconSet,glyph,stroke,emphasis,navMotion,density}=initialVisual
  return <Panel kind="glyphs" icon={<PenTool/>} label={t("图标与布局","Icons and layout")} summary={family[p.iconSet]}>
    <div className="glyph-specimen" role="group" aria-label={t("预览导航","Preview navigation")}>
      {shapes.map((Shape,i)=><Button type="button" key={i} variant="ghost" aria-pressed={i===view}
        aria-label={t("切换预览 ","Preview ")+(i+1)} onClick={()=>select(i)}>
        <Shape className="nav-symbol" aria-hidden/>
      </Button>)}
    </div>
    <IconChooser mac={mac} t={t} value={p.iconSet} change={next=>saveVisual({iconSet:next})}/>
    {p.iconSet==="lucide"&&<>
    <Field><FieldLabel>{t("图标材质","Icon style")}</FieldLabel>
      <Options label={t("图标材质","Icon style")} items={looks} value={p.glyph} change={glyph=>saveVisual({glyph})}/></Field>
    <Field><FieldLabel>{t("轮廓粗细","Stroke weight")}</FieldLabel>
      <Options label={t("轮廓粗细","Stroke weight")} value={p.stroke} change={stroke=>saveVisual({stroke})}
        items={[["fine",t("纤细","Fine")],["regular",t("标准","Regular")],["bold",t("醒目","Bold")]] as const}/></Field>
    </>}
    <Field><FieldLabel>{t("选中标记","Active marker")}</FieldLabel>
      <Options label={t("选中标记","Active marker")} value={p.emphasis} change={emphasis=>saveVisual({emphasis})}
        items={[["plain",t("原始","Default")],["line",t("下划线","Line")],["light",t("光晕","Halo")]] as const}/></Field>
    <Field><FieldLabel>{t("选中动效","Selection motion")}</FieldLabel>
      <Options label={t("选中动效","Selection motion")} value={p.navMotion} change={navMotion=>saveVisual({navMotion})}
        items={[["lift",t("轻跃","Lift")],["tilt",t("摇摆","Tilt")],["off",t("关闭","Off")]] as const}/></Field>
    <Field><FieldLabel>{t("菜单间距","Menu spacing")}</FieldLabel>
      <Options label={t("菜单间距","Menu spacing")} value={p.density} change={density=>saveVisual({density})}
        items={[["compact",t("紧凑","Compact")],["normal",t("标准","Regular")],["roomy",t("宽松","Roomy")]] as const}/></Field>
    <Button type="button" variant="ghost" onClick={()=>saveVisual({iconSet,glyph,stroke,emphasis,navMotion,density})}><RotateCcw data-icon="inline-start"/>{t("还原图标与布局","Reset icons")}</Button>
  </Panel>
}
