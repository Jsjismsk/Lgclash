import { isOriginal } from "./sceneTypes.ts"
import { backgroundLabels } from "../theme/backgroundCatalog.ts"

export type ShowMode="all"|"saved"|"recent"
export const galleryKey="lg.visual.gallery"
export type GalleryMemory={saved:string[];recent:string[]}
export const eligibleWallpaper=(id:string)=>id==="solid" || Object.prototype.hasOwnProperty.call(backgroundLabels,id)
function validList(value:unknown,limit:number){
  return Array.isArray(value)?[...new Set(value.filter(v=>typeof v==="string" && eligibleWallpaper(v)))].slice(0,limit):[]
}
export function decodeGallery(text:string|null):GalleryMemory{
  try{
    const raw=JSON.parse(text||"{}")
    return {saved:validList(raw.saved,96),recent:validList(raw.recent,12)}
  }catch{return {saved:[],recent:[]}}
}
export function visit(current:GalleryMemory,id:string){
  if(!eligibleWallpaper(id)||current.recent[0]===id)return current
  return {...current,recent:[id,...current.recent.filter(n=>n!==id)].slice(0,12)}
}
export function favorite(current:GalleryMemory,id:string){
  if(!eligibleWallpaper(id))return current
  const saved=current.saved.includes(id)?current.saved.filter(n=>n!==id):[id,...current.saved]
  return {...current,saved:saved.slice(0,96)}
}
export function findPapers<T extends string>(all:T[],state:GalleryMemory,mode:ShowMode,query:string){
  const text=query.trim().toLowerCase().replace(/[\s_-]+/g,"")
  const source=mode==="all"?all:state[mode].filter((id):id is T=>all.includes(id as T))
  return source.filter(id=>{
    if(!text)return true
    const label=id==="photo"?"相册照片图片photo":id==="solid"?"纯色solid":backgroundLabels[id as keyof typeof backgroundLabels]
    return (label+" "+id+(isOriginal(id)?" 动态场景原创lgclash":"")).toLowerCase().replace(/[\s_-]/g,"").includes(text)
  })
}
