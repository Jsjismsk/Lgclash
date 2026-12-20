import { frameStats } from "./frameStats"
type Result=NonNullable<ReturnType<typeof frameStats>>&{
  stamp:number; samples:number[]; firstMode:string; lastMode:string
}
type State={records:Result[];seconds:number;left:number;interrupted:boolean}
let state:State={records:[],seconds:0,left:0,interrupted:false}
const listeners=new Set<()=>void>()
export function followFrameSession(onChange:()=>void){
  listeners.add(onChange)
  return ()=>{listeners.delete(onChange)}
}
export const currentFrameSession=()=>state
function update(changes:Partial<State>){
 state={...state,...changes}
 for(const listener of listeners)listener()
}

let cancel:(()=>void)|undefined
export const stopSample=()=>cancel?.()
export function clearSamples(){stopSample();update({records:[],interrupted:false})}

export function startSample(seconds:5|12){
 if(cancel||document.hidden)return
 const mode=()=>document.documentElement.dataset.frameBudget??"normal"
 const initial=mode()
 const samples:number[]=[]
 let id=0,last=0,origin=0,finished=false
 const timeout=window.setTimeout(interrupt,seconds*1000+3000)
 function interrupt(){finish(false,true)}
 function finish(save:boolean,interrupted=false){
  if(finished)return
  finished=true
  cancelAnimationFrame(id);clearTimeout(timeout)
  document.removeEventListener("visibilitychange",interrupt)
  window.removeEventListener("pagehide",interrupt)
  cancel=undefined
  const stats=save?frameStats(samples):undefined
  const records=stats?[{...stats,stamp:Date.now(),samples,firstMode:initial,lastMode:mode()},...state.records].slice(0,3):state.records
  update({records,seconds:0,left:0,interrupted:interrupted||save&&!stats})
 }
 function frame(t:number){
  if(document.hidden){interrupt();return}
  if(!origin)origin=t
  if(last>0&&t>last)samples.push(t-last)
  last=t
  const rest=seconds*1000-(t-origin)
  if(rest<=0){finish(true);return}
  if(state.left!==Math.ceil(rest/1000))update({left:Math.ceil(rest/1000)})
  id=requestAnimationFrame(frame)
 }
 cancel=()=>finish(false)
 document.addEventListener("visibilitychange",interrupt)
 window.addEventListener("pagehide",interrupt)
 update({seconds,left:seconds,interrupted:false})
 id=requestAnimationFrame(frame)
}
