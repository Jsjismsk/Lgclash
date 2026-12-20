import { memo,useId } from "react"
import { scenePalette } from "./skyPalette"

// The same center and scale as the animated Strands canvas. No drawing loop,
// GPU context or extra hit area when the renderer uses the still image.
export const StillOrb=memo(function StillOrb({colors,dark}:{colors:string[];dark:boolean}){
 const id="lens"+useId().replace(/[^a-zA-Z0-9-]/g,"")
 const tones=scenePalette(colors,dark)
 const url=(part:string)=>"url(#"+id+part+")"
 const stops=tones.map((color,i)=><stop key={i} offset={i/(tones.length-1)} stopColor={color}/>)
 return <svg viewBox="0 0 200 200" width="100%" height="100%" className="absolute inset-0 size-full pointer-events-none"
  aria-hidden focusable="false" data-static-orb="" data-glass-skip="">
  <defs>
   <linearGradient id={id+"wave"} x1=".1" y1="0" x2=".84" y2=".84">{stops}</linearGradient>
   <linearGradient id={id+"flow"} x2=".16" y2="1">{stops}</linearGradient>
   <radialGradient id={id+"glass"} cx=".44" cy=".35" r=".68">
    <stop stopColor={dark?"#151b29":"#ffffff"}/>
    <stop offset=".66" stopColor={dark?"#171e2e":"#f1f5ff"}/>
    <stop offset=".89" stopColor={tones[tones.length-1]} stopOpacity=".32"/>
    <stop offset=".97" stopColor={dark?"#151b29":"#ffffff"}/>
    <stop offset="1" stopColor={tones[0]} stopOpacity=".78"/>
   </radialGradient>
   <linearGradient id={id+"shine"} x1=".5" y1="0" x2=".5" y2="1">
    <stop stopColor="#fff" stopOpacity={dark?".56":"1"}/>
    <stop offset=".23" stopColor="#fff" stopOpacity=".06"/>
    <stop offset=".64" stopColor="#fff" stopOpacity="0"/>
    <stop offset="1" stopColor="#fff" stopOpacity={dark?".31":".9"}/>
   </linearGradient>
   <clipPath id={id+"clip"}><circle cx="100" cy="100" r="85.5"/></clipPath>
  </defs>
  <circle cx="100" cy="100" r="86" fill={dark?"#151b29":"#f3f6ff"}/>
  <circle cx="100" cy="100" r="86" stroke={url("wave")} strokeOpacity=".52" fill={url("glass")}/>
  <g clipPath={url("clip")}>
   <path fill={url("flow")} opacity=".54" d="M8 100C56 40 85 165 120 101S167 103 192 100C162 106 157 42 117 122S50 60 8 100"/>
   <path fill={url("wave")} opacity=".9" d="M9 99C57 120 55 20 110 88S174 99 191 100C144 169 122 131 93 99S42 120 9 99"/>
   <path fill={url("flow")} opacity=".74" d="M12 101C74 76 65 141 117 92Q156 65 188 101C143 60 100 183 57 127Q33 104 12 101"/>
   <path fill={url("wave")} opacity=".48" d="M10 99C71 151 86 30 127 94Q158 120 190 100C130 130 120 68 88 101S29 134 10 99"/>
   <path d="M9 101C69 111 62 37 111 99T191 99M10 100Q58 122 86 99T135 88T191 100"
     stroke="#fff" strokeWidth=".86" strokeOpacity=".68" fill="none"/>
   <circle cx="100" cy="100" r="84.5" stroke={url("shine")} strokeWidth="3.2" fill="none"/>
   <path d="M37 52C62 19 102 10 137 29Q85 14 37 52" fill="#fff" opacity={dark?".56":".97"}/>
  </g>
 </svg>
})
