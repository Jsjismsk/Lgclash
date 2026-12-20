import type {LibraryProfile} from "../profileLibrary"
export type HealthItem=LibraryProfile&{id:string}
export type RiskMode="alerts"|"all"|"expired"|"expiring"|"low"|"stale"
export type ListOrder="expiry"|"quota"|"age"
export type Watch={horizon:1|7|14|30;low:5|10|20|30}
export const watchKey="lg.profiles.watch"

export function readWatch(raw:string|null):Watch{
 let value:Partial<Watch>={}
 try{value=JSON.parse(raw||"{}")??{}}catch{}
 return {horizon:([1,7,14,30].includes(value.horizon??0)?value.horizon:7) as Watch["horizon"],low:([5,10,20,30].includes(value.low??0)?value.low:10) as Watch["low"]}
}
const day=86400000
export function inspectProfiles(profiles:HealthItem[],now:number,settings:Watch,view:RiskMode,order:ListOrder){
 const rows=profiles.map(item=>{
  const expires=item.expiresAt&&item.expiresAt>=Date.UTC(2000,0)&&item.expiresAt<Date.UTC(2100,0)?item.expiresAt:undefined
  const left=typeof item.remainingPercent==="number"&&Number.isFinite(item.remainingPercent)?Math.max(0,Math.min(item.remainingPercent,100)):undefined
  const days=expires!=null?Math.ceil((expires-now)/day):undefined
  const expired=expires!=null&&expires<=now
  const expiring=!expired&&days!=null&&days<=settings.horizon
  const low=left!=null&&left<=settings.low
  const stale=!item.local && now-item.updatedAt>=day*7
  return {item,left,days,expires,expired,expiring,low,stale,alerts:expired||expiring||low||stale}
 })
 const count=(k:Exclude<RiskMode,"all">)=>rows.filter(row=>row[k]).length
 const weight=(row:typeof rows[number])=>order==="expiry"?row.expires??Infinity:order==="quota"?row.left??Infinity:row.item.updatedAt
 const visible=rows.filter(row=>view==="all"||row[view]).sort((a,b)=>weight(a)-weight(b))
 return {visible,total:rows.length,alerts:count("alerts"),expiring:count("expiring"),expired:count("expired"),low:count("low"),stale:count("stale")}
}
