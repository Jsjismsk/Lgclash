import type { RatePoint } from "../timeline"

export type Span=[number,number]
export function clippedSpan([from,to]:Span,points:number):Span{
 const end=Math.max(1,Math.min(points-1,Math.max(from,to)))
 const start=Math.max(0,Math.min(end-1,Math.min(from,to)))
 return [start,end]
}
export function moveEndpoint([a,b]:Span,index:number):Span{
 if(index===a||index===b)return [a,b]
 return Math.abs(a-index)<Math.abs(b-index)?[index,b]:[a,index]
}

export function inspectSpan(rows:RatePoint[],span:Span){
 const [a,b]=clippedSpan(span,rows.length)
 const first=rows[a],last=rows[b]
 const duration=(last.time-first.time)/1000
 const gaps=rows.slice(a+1,b+1).filter(p=>p.gap).length
 const previous=rows[a-(b-a)]
 return {duration,gaps,first,last,series:(key:"download"|"upload")=>{
   const n=key==="download"?"down":"up"
   const bytes=last[n]-first[n]
   const rate=bytes/duration
   const prior=previous?(first[n]-previous[n])*1000/(first.time-previous.time):undefined
   const change=prior!=null&&prior>0?(rate-prior)/prior*100:undefined
   const valid=rows.slice(a+1,b+1).filter(p=>!p.gap)
   const peak=valid.reduce<RatePoint|undefined>((best,p)=>!best||p[key]>best[key]?p:best,undefined)
   return {bytes,rate,prior,change,peak}
 }}
}
