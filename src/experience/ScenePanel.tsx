import { Sparkles } from "lucide-react"
import { Field,FieldLabel,FieldDescription } from "@/components/ui/field"
import { Badge } from "../components/ui/badge"
import { Button } from "@/components/ui/button"
import { Panel, Options, StudioSwitch, type Translate } from "./Studio"
import { OriginalScene } from "./OriginalScene"
import { originals,originalNames,type Original } from "./sceneTypes"
import { saveVisual,useVisual } from "./preferencesReact"

export function ScenePanel({t,choose,value,colors,dark,animate,disabled=false}:{
  t:Translate;choose:(name:Original)=>void;value:string;colors:string[];dark:boolean;animate:boolean;disabled?:boolean
}){
  const {sceneSpeed,sceneDetail,sceneTouch,sceneAim,lightAxis,lightContrast,depth,turn}=useVisual()
  return <Panel kind="scenes" label={t("动态场景","Live scenes")} summary={String(originalNames.length)} icon={<Sparkles/>}>
    <div className="scene-picker">{originalNames.map(name=>
      <Button type="button" key={name} aria-label={t(originals[name],name.replace(/([a-z])([A-Z])/g,"$1 $2"))} data-scene-pick={name} variant="ghost" aria-pressed={value===name}
        disabled={disabled} onClick={()=>choose(name)}>
        <OriginalScene name={name} dark={dark} colors={colors} small animated={animate}/>
        <Badge variant="outline" className="scene-label" aria-hidden>{t(originals[name],name.replace(/([a-z])([A-Z])/g,"$1 $2"))}</Badge>
      </Button>)}</div>
    <Field><FieldLabel>{t("运动速度","Speed")}</FieldLabel>
      <Options label={t("运动速度","Speed")} value={sceneSpeed} change={sceneSpeed=>saveVisual({sceneSpeed})}
        items={[["slow",t("静缓","Slow")],["normal",t("标准","Normal")],["fast",t("疾速","Fast")]] as const}/></Field>
    <Field><FieldLabel>{t("绘制密度","Detail")}</FieldLabel>
      <Options label={t("绘制密度","Detail")} value={sceneDetail} change={sceneDetail=>saveVisual({sceneDetail})}
        items={[["light",t("精简","Light")],["normal",t("均衡","Balanced")],["rich",t("丰富","Rich")]] as const}/></Field>
    {["PrismTide","SolarLens","VeilArc","FluxField","MeteorRain","PrismRose"].includes(value)&&<>
      <Field><FieldLabel>{t("光场方向","Orientation")}</FieldLabel>
        <Options label={t("光场方向","Orientation")} value={lightAxis} change={lightAxis=>saveVisual({lightAxis})}
          items={[["forward",t("水平","Level")],["vertical",t("纵向","Vertical")],["diagonal",t("右倾","Right")],["reverse",t("左倾","Left")]] as const}/></Field>
      <Field><FieldLabel>{t("明暗层次","Contrast")}</FieldLabel>
        <Options label={t("明暗层次","Contrast")} value={lightContrast} change={lightContrast=>saveVisual({lightContrast})}
          items={[["soft",t("柔和","Soft")],["standard",t("常规","Normal")],["high",t("鲜明","Bold")]] as const}/></Field>
    </>}
    {["CrystalShell","ArcKnot","GlassRidge","FluxField","MeteorRain","PrismRose"].includes(value)&&<>
      <Field><FieldLabel>{t("观察距离","Distance")}</FieldLabel>
        <Options label={t("观察距离","Distance")} value={depth} change={depth=>saveVisual({depth})}
          items={[["far",t("远景","Wide")],["normal",t("中景","Medium")],["close",t("近景","Close")]] as const}/></Field>
      <Options label={t("转动方向","Direction")} value={turn} change={turn=>saveVisual({turn})}
        items={[["left",t("逆向","Reverse")],["right",t("正向","Forward")]] as const}/>
    </>}
    {value==="FluxField"&&<FieldDescription>{t("流线连接两个移动的光点，点按会短暂把磁极拉向落点。","Curves link two moving poles. Tap to draw them toward the pointer.")}</FieldDescription>}
    {value==="MeteorRain"&&<FieldDescription>{t("三层流星以不同速度掠过。点按让星轨从落点向外散开。","Meteors cross at three speeds. Tap to scatter the streaks.")}</FieldDescription>}
    {value==="PrismRose"&&<FieldDescription>{t("多层棱镜沿相反方向旋转，点按改变花窗中心和开合。","Facets rotate in opposite directions. Tap to shift and open the rosette.")}</FieldDescription>}
    <StudioSwitch label={t("点按扰动","Touch ripples")} value={sceneTouch==="yes"} change={v=>saveVisual({sceneTouch:v?"yes":"no"})}/>
    {sceneTouch==="yes"&&<Options label={t("场景交互","Interaction")} value={sceneAim} change={sceneAim=>saveVisual({sceneAim})}
       items={[["tap",t("仅点按","Tap only")],["follow",t("跟随移动","Follow")]] as const}/>}
    <FieldDescription>{t("跟随移动会让场景焦点追随手指或鼠标，停止移动后缓慢复位。只影响动态场景，不改变页面滚动。","Follow steers the scene with touch or pointer movement and eases back to rest. Scrolling remains unchanged.")}</FieldDescription>
  </Panel>
}
