import {decodeVisual,type VisualSettings} from "./preferences.ts"
import {eligibleWallpaper} from "./galleryState.ts"
import {isHex,readRoles,roleKeys,type RoleColors} from "../theme/palette.ts"
import {migrateBackground,type Effect} from "../theme/backgroundCatalog.ts"

export type Look={colors:string[];roles?:RoleColors;background:Effect|"solid";visual:VisualSettings}
export type NamedLook=Look & { name:string }
export type Schedule={enabled:boolean;day:string;night:string}
export const shelf="lg.lookbook"
export const hours="lg.theme.hours"
export const defaultHours:Schedule={enabled:false,day:"07:00",night:"19:00"}
export function validTime(text:unknown):text is string {
 return typeof text==="string"&&/^([01]\d|2[0-3]):[0-5]\d$/.test(text)
}
export function readHours(raw:string|null):Schedule {
 try{
  const p=JSON.parse(raw||"{}")
  if(validTime(p.day)&&validTime(p.night)&&p.day!==p.night)return {day:p.day,night:p.night,enabled:p.enabled===true}
 }catch{ /* corrupted records fall back to manual mode */ }
 return defaultHours
}
export function scheduledMode(p:Schedule,date:Date):"dark"|"light"|undefined{
 if(!p.enabled)return undefined
 const time=String(date.getHours()).padStart(2,"0")+":"+String(date.getMinutes()).padStart(2,"0")
 const daylight=p.day<p.night?time>=p.day&&time<p.night:time>=p.day||time<p.night
 return daylight?"light":"dark"
}
export function parseLook(value:unknown):Look|null{
 if(!value||typeof value!=="object")return null
 const p=value as Look
 const background=migrateBackground(p.background)
 if(typeof background!=="string"||!eligibleWallpaper(background)||!Array.isArray(p.colors)||p.colors.length<1||p.colors.length>7||!p.colors.every(isHex))return null
 const result:Look={background,colors:p.colors.slice(),visual:decodeVisual(p.visual)}
 if(p.roles!==undefined){
   if(!p.roles||!roleKeys.every(key=>isHex(p.roles?.[key])))return null
   result.roles=readRoles(p.roles,p.colors)
 }
 return result
}
export function readLooks(raw:string|null):NamedLook[]{
 try{
  const sets=JSON.parse(raw||"[]")
  if(!Array.isArray(sets))return []
  const result:NamedLook[]=[]
  for(const obj of sets.slice(0,8)){
   const look=parseLook(obj)
   if(!look||typeof obj.name!=="string"||!obj.name.trim())continue
   const name=obj.name.trim().slice(0,40)
   if(!result.some(s=>s.name===name))result.push({...look,name})
  }
  return result
 }catch{return []}
}
