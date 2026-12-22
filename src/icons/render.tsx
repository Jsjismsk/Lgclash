import {createElement,forwardRef,useSyncExternalStore,type ReactElement} from "react"
import type {LucideIcon,LucideProps} from "lucide-react"
import type {IconSet} from "./sets"

// All paths are allowlisted at generation time. No third-party script, raw
// markup or remote asset is involved when a user switches icon styles.
type Shape=[string, Record<string,string>, ...Shape[]]
export type Glyph=[number,number,...Shape[]]
type Pack=Record<string,Glyph>
type Selection={id:IconSet;pack?:Pack;error?:boolean}
const packs=import.meta.glob<string>("./packs/*.json",{query:"?raw",import:"default"})
const cache=new Map<IconSet,Promise<Pack>>()
const listeners=new Set<()=>void>()
let current:Selection={id:"lucide"}
let wanted:IconSet="lucide"
function subscribe(listener:()=>void) {
  listeners.add(listener)
  return ()=>{listeners.delete(listener)}
}
function snapshot(){return current}
export function useIconSet(){return useSyncExternalStore(subscribe,snapshot)}
function publish(next:Selection){
  current=next
  for(const notify of listeners)notify()
}
export async function applyIconSet(id:IconSet){
  wanted=id
  if(current.id===id&&!current.error)return
  if(id==="lucide"){publish({id});return}
  try{
    let pending=cache.get(id)
    if(!pending){
      pending=packs["./packs/"+id+".json"]().then(text=>JSON.parse(text) as Pack)
      cache.set(id,pending)
    }
    const pack=await pending
    if(wanted===id&&current.pack!==pack)publish({id,pack})
  }catch{
    cache.delete(id)
    if(wanted===id)publish({id:"lucide",error:true})
  }
}

function draw([tag,attributes,...children]:Shape,key:number):ReactElement {
  return createElement(tag,{...attributes,key},...children.map(draw))
}
// React elements are immutable. Reuse static geometry across rows and polls.
const drawings=new WeakMap<Glyph,ReactElement[]>()
function paths(glyph:Glyph){
  let shapes=drawings.get(glyph)
  if(!shapes){
    const [,,...nodes]=glyph
    shapes=nodes.map(draw)
    drawings.set(glyph,shapes)
  }
  return shapes
}

export function previewGlyph(glyph:Glyph) {
  return <svg aria-hidden="true" width="22" height="22" viewBox={`0 0 ${glyph[0]} ${glyph[1]}`} fill="none">
    {paths(glyph)}
  </svg>
}

export function themed(name:string,Default:LucideIcon):LucideIcon{
  const Symbol=forwardRef<SVGSVGElement,LucideProps>((props,ref)=>{
    const {id,pack}=useIconSet()
    const glyph=pack?.[name]
    if(!glyph)return <Default {...props} ref={ref} data-icon-set="lucide"/>
    const {size=24,color="currentColor",absoluteStrokeWidth:_,nonScalingStroke:__,strokeWidth:___,children,...rest}=props
    const labelled=rest["aria-label"]||rest["aria-labelledby"]||children||rest.role
    return <svg ref={ref} width={size} height={size} color={color} fill="none"
      viewBox={`0 0 ${glyph[0]} ${glyph[1]}`} aria-hidden={labelled?undefined:true}
      {...rest} data-icon-set={id}>
      {paths(glyph)}{children}
    </svg>
  })
  Symbol.displayName=name
  return Symbol
}
