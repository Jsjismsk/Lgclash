import { Sparkles } from "lucide-react"
import { Field,FieldLabel,FieldDescription } from "@/components/ui/field"
import { Button } from "@/components/ui/button"
import { Panel, Options, StudioSwitch, type Translate } from "./Studio"
import { OriginalScene } from "./OriginalScene"
import { originals,originalNames,type Original } from "./sceneTypes"
import { saveVisual,useVisual } from "./preferencesReact"

export function ScenePanel({t,choose,value,colors,dark,animate,disabled=false}:{
  t:Translate;choose:(name:Original)=>void;value:string;colors:string[];dark:boolean;animate:boolean;disabled?:boolean
}){
  const {sceneSpeed,sceneDetail,sceneTouch}=useVisual()
  return <Panel kind="scenes" label={t("动态场景","Live scenes")} summary={String(originalNames.length)} icon={<Sparkles/>}>
    <div className="scene-picker">{originalNames.map(name=>
      <Button type="button" key={name} data-scene-pick={name} variant="ghost" aria-pressed={value===name}
        disabled={disabled} onClick={()=>choose(name)}>
        <OriginalScene name={name} dark={dark} colors={colors} small animated={animate}/>
        <span>{t(originals[name],name.replace(/([a-z])([A-Z])/g,"$1 $2"))}</span>
      </Button>)}</div>
    <Field><FieldLabel>{t("运动速度","Speed")}</FieldLabel>
      <Options label={t("运动速度","Speed")} value={sceneSpeed} change={sceneSpeed=>saveVisual({sceneSpeed})}
        items={[["slow",t("静缓","Slow")],["normal",t("标准","Normal")],["fast",t("疾速","Fast")]] as const}/></Field>
    <Field><FieldLabel>{t("绘制密度","Detail")}</FieldLabel>
      <Options label={t("绘制密度","Detail")} value={sceneDetail} change={sceneDetail=>saveVisual({sceneDetail})}
        items={[["light",t("精简","Light")],["normal",t("均衡","Balanced")],["rich",t("丰富","Rich")]] as const}/></Field>
    <StudioSwitch label={t("点按扰动","Touch ripples")} value={sceneTouch==="yes"} change={v=>saveVisual({sceneTouch:v?"yes":"no"})}/>
    <FieldDescription>{t("点按页面吸引星点，或沿落点加速穿行。上述选项仅作用于这些场景。","Tap to attract stars or surge forward. These controls apply to the scenes above.")}</FieldDescription>
  </Panel>
}
