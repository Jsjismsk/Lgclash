import {applyIconSet} from "../icons/render"
import "./reading.css"
import {useLayoutEffect,useSyncExternalStore} from "react"
import { appearanceKey,decodeVisual,readVisual,type VisualSettings } from "./preferences"

let state=readVisual(localStorage.getItem(appearanceKey))
void applyIconSet(state.iconSet)
const subscribers=new Set<()=>void>()
const subscribe=(fn:()=>void)=>{subscribers.add(fn);return ()=>{subscribers.delete(fn)}}
const snapshot=()=>state
export function saveVisual(update:Partial<VisualSettings>){
  const before=state.iconSet
  state=decodeVisual({...state,...update})
  localStorage.setItem(appearanceKey,JSON.stringify(state))
  if(before!==state.iconSet)void applyIconSet(state.iconSet)
  for(const listener of subscribers)listener()
}
export function useVisual(){return useSyncExternalStore(subscribe,snapshot)}
export function useStyleRoot(){
  useLayoutEffect(()=>{
    function apply(){
      const root=document.documentElement
      for(const [key,value] of Object.entries(state)){
        if(root.dataset[key]!==value)root.dataset[key]=value
      }
    }
    apply()
    return subscribe(apply)
  },[])
}
