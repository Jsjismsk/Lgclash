export const thresholds=[8.5,11.3,17,25,34,50]

export function frameStats(samples:readonly number[]){
 const times=samples.filter(t=>Number.isFinite(t)&&t>0).sort((a,b)=>a-b)
 if(times.length<2)return
 const total=times.reduce((sum,t)=>sum+t,0)
 const q=(p:number)=>times[Math.ceil(times.length*p)-1]
 const distribution=thresholds.map(()=>0)
 distribution.push(0)
 for(const t of times){
   const slot=thresholds.findIndex(value=>t<=value)
   distribution[slot<0?thresholds.length:slot]++
 }
 return {count:times.length,elapsed:total,fps:1000*times.length/total,median:q(.5),p95:q(.95),
    slow:times.filter(n=>n>50).length,worst:times[times.length-1],distribution}
}

export function budgetHit(samples:readonly number[],hz:number){
 const valid=samples.filter(t=>Number.isFinite(t)&&t>0)
 // Slight tolerance for timestamp rounding in WebViews.
 return valid.length?Math.round(100*valid.filter(n=>n<=1000/hz+.35).length/valid.length):0
}
