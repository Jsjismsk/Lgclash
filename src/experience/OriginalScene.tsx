import { memo, useEffect, useRef } from "react"
import { useVisual } from "./preferencesReact"
import { clamp,pixelRatio,type Original,type SceneTick } from "./sceneTypes"
import { skyScene } from "./skyScene"
import { scenePalette } from "./skyPalette"
import { lightForms } from "./lightForms"
import { starfield } from "./starfield"
import "./original-scenes.css"

type Props={name:Original;colors:string[];dark:boolean;animated:boolean;small?:boolean;balanced?:boolean}
export const OriginalScene=memo(function OriginalScene({name,colors,dark,animated,small=false,balanced=false}:Props){
  const element=useRef<HTMLCanvasElement>(null)
  const {sceneSpeed,sceneDetail,sceneTouch,sceneAim,lightAxis,lightContrast,depth,turn}=useVisual()
  useEffect(()=>{
    const canvas=element.current
    if(!canvas)return
    const ctx=canvas.getContext("2d",{alpha:false})
    if(!ctx)return
    let paint=skyScene(name)??lightForms(name)??starfield(name)
    let loadSpace=["CrystalShell","ArcKnot","GlassRidge"].includes(name)
    const query=matchMedia("(prefers-reduced-motion: reduce)")
    const frame:SceneTick={ctx,width:0,height:0,ratio:1,dark,colors:scenePalette(colors,dark),time:1.8,touchX:.5,touchY:.5,pulse:0,
      depth,turn,direction:lightAxis==="reverse"?-.78:lightAxis==="vertical"?Math.PI/2:lightAxis==="diagonal"?.56:0,
      contrast:lightContrast==="soft"?.57:lightContrast==="high"?1.21:.88,
      detail:sceneDetail==="rich"?1.45:sceneDetail==="light"||balanced?.65:1,thumbnail:small}
    const speed=sceneSpeed==="fast"?1.7:sceneSpeed==="slow"?.48:1
    let tick=0,last=0,visible=!small,paused=false
    let cursorX=.5,cursorY=.5,moved=false
    const canDraw=()=>visible && !paused && !document.hidden && frame.width>0 && frame.height>0
    const motion=()=>animated && !query.matches
    const render=()=>{
      ctx.setTransform(frame.ratio,0,0,frame.ratio,0,0)
      ctx.globalAlpha=1
      ctx.globalCompositeOperation="source-over"
      ctx.fillStyle=dark?"#08111f":"#f7faff"
      ctx.fillRect(0,0,frame.width,frame.height)
      if(loadSpace) {
        loadSpace=false
        void import("./spatial.mjs").then(({spatialPainter})=>{
          if(paused)return
          paint=spatialPainter(name,small,frame.detail)
          if(canDraw())render()
        }).catch(()=>{ /* The local 2D fallback remains available. */ })
      }
      paint(frame)
    }
    const run=(now:number)=>{
      if(!canDraw()||!motion())return
      tick=requestAnimationFrame(run)
      if(small && now-last<80 || !small && document.documentElement.dataset.frameBudget==="light" && now-last<32)return
      const dt=last?clamp(now-last,0,small?160:58)/1000:0
      frame.time+=speed*dt
      frame.pulse*=Math.exp(-dt*2.35)
      if(sceneAim==="follow"){
        const amount=1-Math.exp(-dt*12)
        frame.touchX+=(cursorX-frame.touchX)*amount
        frame.touchY+=(cursorY-frame.touchY)*amount
        if(moved){frame.pulse=Math.max(frame.pulse,.7);moved=false}
      }
      last=now
      render()
    }
    const sync=()=>{
      cancelAnimationFrame(tick);last=0
      if(!canDraw())return
      if(!motion())frame.pulse=0
      render()
      if(motion())tick=requestAnimationFrame(run)
    }
    const size=()=>{
      const w=Math.max(0,canvas.clientWidth),h=Math.max(0,canvas.clientHeight)
      if(!visible||!w||!h)return
      const ratio=pixelRatio(w,h,devicePixelRatio,small,balanced)
      frame.ratio=ratio
      frame.width=w;frame.height=h
      canvas.width=Math.ceil(w*ratio);canvas.height=Math.ceil(h*ratio)
      sync()
    }
    function hit(e:PointerEvent){
      if(!canDraw()||!motion()||e.button!==0||!e.isPrimary)return
      cursorX=frame.touchX=clamp(e.clientX/frame.width)
      cursorY=frame.touchY=clamp(e.clientY/frame.height)
      frame.pulse=1
    }
    function track(e:PointerEvent){
      if(!e.isPrimary||!canDraw()||!motion())return
      cursorX=clamp(e.clientX/frame.width)
      cursorY=clamp(e.clientY/frame.height)
      moved=true
    }
    const watch=new IntersectionObserver(([entry])=>{
      visible=entry.isIntersecting
      if(visible)size();else sync()
    })
    watch.observe(canvas)
    const resize=new ResizeObserver(size);resize.observe(canvas)
    size()
    query.addEventListener("change",sync)
    document.addEventListener("visibilitychange",sync)
    if(!small&&sceneTouch==="yes"){
      document.addEventListener("pointerdown",hit,{passive:true})
      if(sceneAim==="follow")document.addEventListener("pointermove",track,{passive:true})
    }
    return ()=>{
      paused=true
      resize.disconnect();watch.disconnect()
      cancelAnimationFrame(tick)
      query.removeEventListener("change",sync)
      document.removeEventListener("visibilitychange",sync)
      document.removeEventListener("pointerdown",hit)
      document.removeEventListener("pointermove",track)
    }
  },[name,colors,dark,small,balanced,animated,sceneDetail,sceneSpeed,sceneTouch,sceneAim,lightAxis,lightContrast,depth,turn])
  return <canvas aria-hidden data-glass-skip="" className="original-art" data-scene={name} ref={element}/>
})
