import {useEffect,useState,useSyncExternalStore} from "react"
import {hours,readHours,scheduledMode,type Schedule} from "./lookbook"

let value=readHours(localStorage.getItem(hours))
const subscribers=new Set<()=>void>()
const subscribe=(fn:()=>void)=>{subscribers.add(fn);return ()=>{subscribers.delete(fn)}}
export function changeHours(change:Partial<Schedule>) {
 const next={...value,...change}
 if(next.day===next.night)return
 value=readHours(JSON.stringify(next))
 localStorage.setItem(hours,JSON.stringify(value))
 for(const fn of subscribers)fn()
}
export const useHours=()=>useSyncExternalStore(subscribe,()=>value)
export function useDaylight(){
 const schedule=useHours()
 const [now,update]=useState(()=>new Date())
 useEffect(()=>{
   if(!schedule.enabled)return
   let timer=0
   function refresh(){
     clearTimeout(timer)
     if(document.hidden)return
     update(new Date())
     timer=window.setTimeout(refresh,60020-(Date.now()%60000))
   }
   refresh()
   document.addEventListener("visibilitychange",refresh)
   return ()=>{clearTimeout(timer);document.removeEventListener("visibilitychange",refresh)}
 },[schedule.enabled])
 return scheduledMode(schedule,now)
}
