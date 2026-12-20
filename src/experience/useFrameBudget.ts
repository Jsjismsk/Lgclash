import {useEffect,useState} from "react"
import {loadBand, type LoadBand} from "./frameLoad"

export function useFrameBudget(enabled:boolean) {
  const [band,setBand]=useState<LoadBand>("normal")
  useEffect(()=>{
    const root=document.documentElement
    let id=0,last=0,begin=0,windows=0,lightWindows=0
    let level:LoadBand="normal"
    const timings:number[]=[]
    function apply(value:LoadBand){
      level=value
      root.dataset.frameBudget=value
      setBand(value)
    }
    function sample(t:number){
      if(document.hidden||level==="still")return
      if(!begin)begin=t
      if(last && t-begin>840)timings.push(t-last)
      last=t
      if(timings.length>=12){
        const next=loadBand(timings,level==="light"?++lightWindows:0)
        timings.length=0
        windows=next==="normal"?0:windows+1
        if(next==="normal")lightWindows=0
        if(windows>=2&&level==="normal")apply("light")
        if(next==="still" && windows>=3){apply("still");return}
      }
      id=requestAnimationFrame(sample)
    }
    function restart(){
      cancelAnimationFrame(id)
      last=0;begin=0;windows=0;lightWindows=0;timings.length=0
      if(!document.hidden&&enabled&&level!=="still")id=requestAnimationFrame(sample)
    }
    function retry(){apply("normal");restart()}
    retry()
    document.addEventListener("visibilitychange",restart)
    window.addEventListener("lg:retry-performance",retry)
    return ()=>{
      cancelAnimationFrame(id)
      document.removeEventListener("visibilitychange",restart)
      window.removeEventListener("lg:retry-performance",retry)
    }
  },[enabled])
  return enabled?band:"normal"
}
