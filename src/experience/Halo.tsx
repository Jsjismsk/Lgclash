import { useEffect,useId,useRef,useState, type CSSProperties,type ReactNode } from "react"
import { Orbit, RotateCcw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Field, FieldLabel, FieldDescription } from "@/components/ui/field"
import { Options, Panel, StudioSwitch, type Translate } from "./Studio"
import { defaults, haloSettings, orbitPeriod, strength, type HaloKind, type HaloSettings } from "./orbitModel"
import "./halo.css"

const key="lg.visual.halo"
const initial=()=>haloSettings(localStorage.getItem(key))
// Rotate a full-size HTML layer about its border box. WebKit and Android
// WebView disagree about percentage origins in negative SVG viewBoxes.
// The only SVG transform here is a static translation to a positive center.
function OrbitLayer({reverse=false,children}:{reverse?:boolean;children:ReactNode}){
  return <span className={reverse?"halo-orbit halo-counter":"halo-orbit"}>
    <svg viewBox="0 0 240 240" focusable="false">
      <g className="halo-origin" transform="translate(120 120)">{children}</g>
    </svg>
  </span>
}
const points=Array.from({length:48},(_,i)=>i)
export function Halo({live,busy,up,down,settings}:{
  live:boolean;busy:boolean;up:number;down:number;settings?:HaloSettings
}) {
  const [prefs]=useState(initial)
  const p=settings??prefs
  const [visible,toggle]=useState(true)
  const ref=useRef<HTMLSpanElement>(null)
  const id="orbit"+useId().replace(/:/g,"")
  useEffect(()=>{
    const node=ref.current
    if(!node)return
    let onScreen=true
    const sync=()=>toggle(onScreen&&!document.hidden)
    const observer=new IntersectionObserver(([entry])=>{onScreen=entry.isIntersecting;sync()})
    observer.observe(node);document.addEventListener("visibilitychange",sync)
    return ()=>{observer.disconnect();document.removeEventListener("visibilitychange",sync)}
  },[p.kind])
  if(p.kind==="none")return null
  const a=live&&p.responsive?strength(down):0
  const b=live&&p.responsive?strength(up):0
  return <span aria-hidden data-glass-skip="" ref={ref}
    className="halo-art" data-halo={p.kind} data-spin={p.orbit&&visible} data-live={live||busy}
    style={{"--period":orbitPeriod(p,busy,live)+"s"} as CSSProperties}>
    <svg viewBox="0 0 240 240" focusable="false" className="halo-base">
    <defs>
      <linearGradient id={id} x1="0" x2="1" y1="0" y2="1">
        <stop stopColor="var(--studio-first)"/><stop offset=".5" stopColor="var(--studio-tone)"/>
        <stop offset="1" stopColor="var(--studio-second)"/>
      </linearGradient>
    </defs>
    {p.kind!=="rays"&&<circle cx="120" cy="120" r="108" fill="none" stroke={"url(#"+id+")"}
      opacity={p.kind==="track"?.32:.18} strokeWidth={p.kind==="track"?1:3}/>}
    </svg>
    {p.kind==="track"&&<>
      <OrbitLayer>
        <circle r="108" className="orbit-tail" stroke={"url(#"+id+")"} pathLength="100" strokeDasharray="15 3 1 81"/>
        <circle cx="108" r={3+a*2} fill="var(--studio-first)"/>
        <circle cx="-108" r={2+b*2} fill="var(--studio-second)"/>
      </OrbitLayer>
      <OrbitLayer reverse><circle r="114" stroke={"url(#"+id+")"} fill="none" strokeWidth="1.35"
        strokeDasharray="2 5 32 7 72 226"/><circle cy="114" r="2" fill="var(--studio-tone)"/></OrbitLayer>
    </>}
    {p.kind==="rays"&&<OrbitLayer>{points.map(i=>{
      const level=i<24?a:b
      return <path key={i} d={"M0 -106v-"+(2+(1+Math.cos(i*Math.PI/4))*(1.6+level*2.4))} transform={"rotate("+i*7.5+")"}
        strokeWidth={i%4===0?2.3:1.45} strokeLinecap="round" stroke={i<24?"var(--studio-first)":"var(--studio-second)"}/>
    })}</OrbitLayer>}
    {p.kind==="twin"&&<>
      <OrbitLayer><g strokeWidth="3.4" fill="none" strokeLinecap="round">
        <circle r="108" pathLength="100" stroke="var(--studio-first)" strokeDasharray={10+a*37+" 100"}/>
        <circle r="108" pathLength="100" stroke="var(--studio-second)" strokeDashoffset="-50" strokeDasharray={10+b*37+" 100"}/>
      </g></OrbitLayer>
      <OrbitLayer reverse><circle r="114" stroke={"url(#"+id+")"} strokeWidth="1.6" strokeDasharray="1 5" fill="none"/></OrbitLayer>
    </>}
  </span>
}

export function HaloPanel({t}:{t:Translate}) {
  const [p,set]=useState(initial)
  const [live,activate]=useState(true)
  function update(patch:Partial<HaloSettings>){
    const next={...p,...patch}
    set(next);localStorage.setItem(key,JSON.stringify(next))
  }
  const kinds:[HaloKind,string][]=[["track",t("星轨","Orbit")],["rays",t("声纹","Spokes")],["twin",t("双环","Duet")],["none",t("原始","Plain")]]
  return <Panel kind="halo" icon={<Orbit/>} label={t("光球外环","Orb halo")} summary={kinds.find(([k])=>k===p.kind)?.[1]}>
    <button type="button" className="orbit-demo" onClick={()=>activate(!live)} aria-pressed={live}>
      <span><i/><Halo settings={p} live={live} busy={false} up={34000} down={1600000}/></span>
      <small>{live?t("预览已连接","Connected preview"):t("预览离线","Offline preview")}</small>
    </button>
    <Options label={t("外环样式","Halo style")} items={kinds} value={p.kind} change={kind=>update({kind})}/>
    {p.kind!=="none"&&<>
      <StudioSwitch label={t("随流量变化","Respond to traffic")} value={p.responsive} change={responsive=>update({responsive})}/>
      <FieldDescription>{t("两种颜色分别表示下载和上传，光点大小、弧长或线高随速率变化。","Download and upload use separate colors. Size, arc or height follows transfer speed.")}</FieldDescription>
      <StudioSwitch label={t("环绕动效","Rotate halo")} value={p.orbit} change={orbit=>update({orbit})}/>
      <Field><FieldLabel>{t("旋转速度","Rotation speed")}</FieldLabel>
        <Options label={t("旋转速度","Rotation speed")} disabled={!p.orbit} value={p.speed} change={speed=>update({speed})}
          items={[["calm",t("慢速","Slow")],["normal",t("标准","Normal")],["fast",t("快速","Fast")]] as const}/></Field>
    </>}
    <Button type="button" variant="ghost" size="sm" onClick={()=>update(defaults)}><RotateCcw data-icon="inline-start"/>{t("还原外环","Reset halo")}</Button>
  </Panel>
}
