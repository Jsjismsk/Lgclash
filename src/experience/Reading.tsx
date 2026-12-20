import { useState } from "react"
import { CaseSensitive,RotateCcw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Field, FieldLabel, FieldDescription } from "@/components/ui/field"
import { Options,Panel,StudioSwitch,type Translate } from "./Studio"
import { saveVisual,useVisual } from "./preferencesReact"
import { initialVisual } from "./preferences"
import "./reading.css"

export function Reading({t}:{t:Translate}) {
  const p=useVisual()
  const [code,show]=useState(false)
  const {numerals,weight,leading,readingScale,wrap,zeros}=initialVisual
  return <Panel kind="reading" icon={<CaseSensitive/>} label={t("数字与阅读","Numbers and reading")} summary={p.readingScale+"%"}>
    <button className="type-proof" type="button" aria-pressed={code} onClick={()=>show(v=>!v)}>
      <small>{t("点按切换排版示例","Tap to switch samples")}</small>
      {code?<pre>{"rules:\n  - DOMAIN-SUFFIX,example.org,DIRECT\n  - IP-CIDR,192.0.2.0/24,Proxy,no-resolve"}</pre>:<>
        <b>08:15:26</b>
        <span>128.6 MiB/s</span>
        <p>{t("同时连接多个设备时，已用流量是上传与下载的合计。","The traffic counter includes both uploads and downloads from connected devices.")}</p>
      </>}
    </button>
    <Field><FieldLabel>{t("数字字体","Numeral style")}</FieldLabel>
      <Options label={t("数字字体","Numeral style")} value={p.numerals} change={numerals=>saveVisual({numerals})}
        items={[["mono",t("等宽","Mono")],["system",t("系统","System")],["serif",t("衬线","Serif")],["match",t("随正文","Body")]] as const}/>
    </Field>
    <Field><FieldLabel>{t("数字字重","Numeral weight")}</FieldLabel>
      <Options label={t("数字字重","Numeral weight")} value={p.weight} change={weight=>saveVisual({weight})}
        items={[["normal",t("常规","Regular")],["strong",t("中粗","Medium")],["heavy",t("粗体","Bold")]] as const}/>
    </Field>
    <StudioSwitch label={t("斜线零（需字体支持）","Slashed zero when supported")} value={p.zeros==="slash"} change={v=>saveVisual({zeros:v?"slash":"normal"})}/>
    <Field><FieldLabel>{t("配置与说明字号","Profiles and detail text")}</FieldLabel>
      <Options label={t("阅读字号","Reading size")} value={p.readingScale} change={readingScale=>saveVisual({readingScale})}
        items={["100","110","120","135"].map(x=>[x as typeof readingScale,x+"%"])}/>
    </Field>
    <Field><FieldLabel>{t("阅读行距","Line spacing")}</FieldLabel>
      <Options label={t("阅读行距","Line spacing")} value={p.leading} change={leading=>saveVisual({leading})}
        items={[["dense",t("紧凑","Tight")],["normal",t("适中","Normal")],["loose",t("宽松","Open")]] as const}/>
    </Field>
    <StudioSwitch label={t("配置原文自动换行","Wrap source lines")} value={p.wrap==="yes"} change={v=>saveVisual({wrap:v?"yes":"no"})}/>
    <FieldDescription>{t("数字设置用于计时和速率。调整配置文字不会改变 YAML 或列表行高。","Numeral settings affect clocks and rates. Reading changes preserve source YAML and list row heights.")}</FieldDescription>
    <Button type="button" size="sm" variant="ghost" onClick={()=>saveVisual({numerals,weight,leading,readingScale,wrap,zeros})}>
      <RotateCcw data-icon="inline-start"/>{t("还原阅读设置","Reset reading settings")}</Button>
  </Panel>
}
