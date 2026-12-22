import {RotateCcw} from "lucide-react"
import {Button} from "@/components/ui/button"
import {ColorPicker} from "../theme/ColorPicker"
import {readRoles, type ColorRole, type RoleColors} from "../theme/palette"
import type {Translate} from "./Studio"
import "./role-editor.css"

type Props={
  t:Translate; value:RoleColors; defaults:string[]; disabled?:boolean
  active?:ColorRole; choose:(key?:ColorRole)=>void
  change:(colors:RoleColors)=>void
}

export function RoleEditor({t,value,defaults,disabled,active,choose,change}:Props) {
  const rows:[ColorRole,string,string][]=[
    ["upload",t("上传","Upload"),t("上传箭头、速率和曲线","Upload arrows, rates and charts")],
    ["download",t("下载","Download"),t("下载箭头、速率和曲线","Download arrows, rates and charts")],
    ["secondary",t("辅助色","Secondary"),t("次级图标与辅助信息","Secondary icons and supporting text")],
    ["deep",t("深色基调","Base"),t("深色图标、文字和阴影的基调","Base tone for icons, text and shadows")],
    ["light",t("玻璃高光","Highlights"),t("浅色卡片与玻璃亮部","Light cards and glass highlights")],
    ["cool",t("玻璃冷调","Glass tint"),t("玻璃边缘与浅色底纹","Glass edges and subtle fills")],
  ]
  const title=t("按用途配色","Individual colors")
  return <section className="role-editor" aria-label={title}>
    <header>
      <h2>{title}</h2>
      <Button type="button" variant="ghost" disabled={disabled} size="sm" onClick={()=>change(readRoles(undefined,defaults))}
        aria-label={t("恢复用途配色","Reset individual colors")}><RotateCcw aria-hidden/>{t("重置","Reset")}</Button>
    </header>
    <p>{t("每项使用一种颜色。为方便阅读，文字和图标会根据明暗模式调整亮度。","Pick one color per use. Text and icons adapt to light and dark modes for readability.")}</p>
    <div className="role-grid">
      {rows.map(([key,label,hint])=><div key={key} data-role-color={key}>
        <div><strong>{label}</strong><small>{hint}</small></div>
        <ColorPicker t={t} color={value[key]} label={label} accessibleName={t("更改"+label,"Edit "+label)}
          open={active===key} disabled={disabled} setOpen={open=>choose(open?key:undefined)}
          apply={hex=>change({...value,[key]:hex})}/>
      </div>)}
    </div>
  </section>
}
