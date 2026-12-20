import { latencyStats, type Series } from "../nodeQuality.ts"

export type Trial = { time:number; values:Series }
export type TrialPoint = ReturnType<typeof latencyStats> & { time:number }

// Bounded, session-only measurements. Never persist node names or profile identifiers.
const groups=new Map<string,Trial[]>()
export const trials=(scope:string):Trial[]=>groups.get(scope)??[]
export const forgetTrials=(scope:string)=>groups.delete(scope)
export function rememberTrial(scope:string, values:Series, time=Date.now()){
  const next=trials(scope).slice(-11)
  next.push({time,values:new Map([...values].map(([k,v])=>[k,v.slice()]))})
  groups.delete(scope)
  groups.set(scope,next)
  if(groups.size>24)groups.delete(groups.keys().next().value!)
  return next
}
export function trend(history:readonly Trial[], name:string) {
  const samples:number[]=[]
  const points:TrialPoint[]=[]
  for(const {time,values} of history){
    const measured=values.get(name)
    if(!measured?.length) continue
    samples.push(...measured)
    points.push({time,...latencyStats(measured)})
  }
  const sorted=samples.filter(n=>n>0 && Number.isFinite(n)).sort((a,b)=>a-b)
  const p95=sorted[Math.ceil(sorted.length*.95)-1] as number|undefined
  const current=points[points.length-1]?.median
  const last=points[points.length-2]?.median
  const delta=current!=null&&last!=null ? current-last : undefined
  return {points,...latencyStats(samples),p95,delta}
}
